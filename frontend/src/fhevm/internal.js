import { RelayerSDKLoader, isFhevmWindowType } from "../fhevm/RelayerSDKLoader";
import { openDB } from "idb";
import { JsonRpcProvider } from "ethers";

export class FhevmReactError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.code = code;
    this.name = "FhevmReactError";
  }
}

function throwFhevmError(code, message, cause) {
  throw new FhevmReactError(code, message, cause ? { cause } : undefined);
}

const isFhevmInitialized = () => {
  if (!isFhevmWindowType(window, console.log)) {
    return false;
  }
  return window.relayerSDK.__initialized__ === true;
};

const fhevmLoadSDK = () => {
  const loader = new RelayerSDKLoader({ trace: console.log });
  return loader.load();
};

const fhevmInitSDK = async (options) => {
  if (!isFhevmWindowType(window, console.log)) {
    throw new Error("window.relayerSDK is not available");
  }
  const result = await window.relayerSDK.initSDK(options);
  window.relayerSDK.__initialized__ = result;
  if (!result) {
    throw new Error("window.relayerSDK.initSDK failed.");
  }
  return true;
};

async function getChainId(providerOrUrl) {
  if (typeof providerOrUrl === "string") {
    const provider = new JsonRpcProvider(providerOrUrl);
    return Number((await provider.getNetwork()).chainId);
  }
  const chainId = await providerOrUrl.request({ method: "eth_chainId" });
  return Number.parseInt(chainId, 16);
}

async function getWeb3Client(rpcUrl) {
  const rpc = new JsonRpcProvider(rpcUrl);
  try {
    const version = await rpc.send("web3_clientVersion", []);
    return version;
  } catch (e) {
    throwFhevmError(
      "WEB3_CLIENTVERSION_ERROR",
      `The URL ${rpcUrl} is not a Web3 node or is not reachable. Please check the endpoint.`,
      e
    );
  } finally {
    rpc.destroy();
  }
}

async function getFHEVMRelayerMetadata(rpcUrl) {
  const rpc = new JsonRpcProvider(rpcUrl);
  try {
    const version = await rpc.send("fhevm_relayer_metadata", []);
    return version;
  } catch (e) {
    throwFhevmError(
      "FHEVM_RELAYER_METADATA_ERROR",
      `The URL ${rpcUrl} is not a FHEVM Hardhat node or is not reachable. Please check the endpoint.`,
      e
    );
  } finally {
    rpc.destroy();
  }
}

async function tryFetchFHEVMHardhatNodeRelayerMetadata(rpcUrl) {
  const version = await getWeb3Client(rpcUrl);
  if (typeof version !== "string" || !version.toLowerCase().includes("hardhat")) {
    return undefined;
  }
  try {
    const metadata = await getFHEVMRelayerMetadata(rpcUrl);
    if (!metadata || typeof metadata !== "object") {
      return undefined;
    }
    if (!("ACLAddress" in metadata && typeof metadata.ACLAddress === "string" && metadata.ACLAddress.startsWith("0x"))) {
      return undefined;
    }
    if (!("InputVerifierAddress" in metadata && typeof metadata.InputVerifierAddress === "string" && metadata.InputVerifierAddress.startsWith("0x"))) {
      return undefined;
    }
    if (!("KMSVerifierAddress" in metadata && typeof metadata.KMSVerifierAddress === "string" && metadata.KMSVerifierAddress.startsWith("0x"))) {
      return undefined;
    }
    return metadata;
  } catch {
    return undefined;
  }
}

async function publicKeyStorageGet(acl) {
  const db = await openDB("fhevm", 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("paramsStore")) {
        db.createObjectStore("paramsStore", { keyPath: "acl" });
      }
      if (!db.objectStoreNames.contains("publicKeyStore")) {
        db.createObjectStore("publicKeyStore", { keyPath: "acl" });
      }
    },
  });

  const pk = await db.get("publicKeyStore", acl).catch(() => null);
  const pp = await db.get("paramsStore", acl).catch(() => null);

  const publicKey = pk?.value
    ? { id: pk.value.publicKeyId, data: pk.value.publicKey }
    : undefined;

  const publicParams = pp?.value ? { "2048": pp.value } : null;

  return { ...(publicKey !== undefined && { publicKey }), publicParams };
}

async function publicKeyStorageSet(acl, publicKey, publicParams) {
  const db = await openDB("fhevm", 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("paramsStore")) {
        db.createObjectStore("paramsStore", { keyPath: "acl" });
      }
      if (!db.objectStoreNames.contains("publicKeyStore")) {
        db.createObjectStore("publicKeyStore", { keyPath: "acl" });
      }
    },
  });
  if (publicKey) {
    await db.put("publicKeyStore", { acl, value: publicKey });
  }
  if (publicParams) {
    await db.put("paramsStore", { acl, value: publicParams });
  }
}

async function resolve(providerOrUrl, mockChains) {
  const chainId = await getChainId(providerOrUrl);
  let rpcUrl = typeof providerOrUrl === "string" ? providerOrUrl : undefined;
  const _mockChains = { 31337: "http://localhost:8545", ...(mockChains ?? {}) };
  if (Object.hasOwn(_mockChains, chainId)) {
    if (!rpcUrl) rpcUrl = _mockChains[chainId];
    return { isMock: true, chainId, rpcUrl };
  }
  return { isMock: false, chainId, rpcUrl };
}

export async function createFhevmInstance({ provider, mockChains, signal, onStatusChange }) {
  const throwIfAborted = () => {
    if (signal.aborted) throw new Error("FHEVM operation was cancelled");
  };
  const notify = (status) => onStatusChange?.(status);

  const { isMock, rpcUrl, chainId } = await resolve(provider, mockChains);

  if (isMock) {
    const fhevmRelayerMetadata = await tryFetchFHEVMHardhatNodeRelayerMetadata(rpcUrl);
    if (fhevmRelayerMetadata) {
      notify?.("creating");
      const fhevmMock = await import("./mock.js");
      const mockInstance = await fhevmMock.fhevmMockCreateInstance({
        rpcUrl,
        chainId,
        metadata: fhevmRelayerMetadata,
      });
      throwIfAborted();
      return mockInstance;
    }
  }

  throwIfAborted();

  if (!isFhevmWindowType(window, console.log)) {
    notify?.("sdk-loading");
    await fhevmLoadSDK();
    throwIfAborted();
    notify?.("sdk-loaded");
  }

  if (!isFhevmInitialized()) {
    notify?.("sdk-initializing");
    await fhevmInitSDK();
    throwIfAborted();
    notify?.("sdk-initialized");
  }

  const relayerSDK = window.relayerSDK;
  const aclAddress = relayerSDK.SepoliaConfig.aclContractAddress;
  if (typeof aclAddress !== "string" || !aclAddress.startsWith("0x")) {
    throw new Error(`Invalid address: ${aclAddress}`);
  }

  const pub = await publicKeyStorageGet(aclAddress);
  throwIfAborted();

  const config = {
    ...relayerSDK.SepoliaConfig,
    network: provider,
    publicKey: pub.publicKey,
    publicParams: pub.publicParams,
  };

  notify?.("creating");
  const instance = await relayerSDK.createInstance(config);

  await publicKeyStorageSet(
    aclAddress,
    instance.getPublicKey(),
    instance.getPublicParams(2048)
  );

  throwIfAborted();
  return instance;
}


