import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ethers } from 'ethers';
import { useFhevm } from './fhevm/useFhevm.js';
import { GenericStringInMemoryStorage } from './fhevm/GenericStringStorage.js';
import { FhevmDecryptionSignature } from './fhevm/FhevmDecryptionSignature.js';
import dayjs from 'dayjs';

const BACKEND_BASE = import.meta.env.VITE_BACKEND_BASE || 'http://localhost:3001';

const ZERO = '0x0000000000000000000000000000000000000000';

export default function App() {
  const [provider, setProvider] = useState(null);
  const [signer, setSigner] = useState(null);
  const [account, setAccount] = useState('');
  const [chainId, setChainId] = useState(0);
  const [creator, setCreator] = useState('');
  const [amountEth, setAmountEth] = useState('0.01');
  const [erc20, setErc20] = useState('');
  const [amountToken, setAmountToken] = useState('1');
  const [contractMeta, setContractMeta] = useState(null);
  const [totalEth, setTotalEth] = useState('0');
  const [totalErc20, setTotalErc20] = useState('0');
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [encTotalEth, setEncTotalEth] = useState('0x');
  const [encTotalErc20, setEncTotalErc20] = useState('0x');
  const storageRef = useRef(new GenericStringInMemoryStorage());

  useEffect(() => {
    if (window.ethereum) {
      const p = new ethers.BrowserProvider(window.ethereum);
      setProvider(p);
      p.getNetwork().then(n => setChainId(Number(n.chainId))).catch(() => {});
      p.listAccounts().then(async accs => {
        if (accs && accs.length) {
          const s = await p.getSigner();
          setSigner(s);
          setAccount(accs[0].address || accs[0]);
        }
      }).catch(() => {});
      window.ethereum.on?.('accountsChanged', async (accs) => {
        if (accs && accs.length) {
          const s = await p.getSigner();
          setSigner(s);
          setAccount(accs[0]);
        } else {
          setSigner(null);
          setAccount('');
        }
      });
      window.ethereum.on?.('chainChanged', () => window.location.reload());
    }
  }, []);

  const connect = async () => {
    if (!provider) return alert('Please install MetaMask');
    await provider.send('eth_requestAccounts', []);
    const s = await provider.getSigner();
    setSigner(s);
    setAccount(await s.getAddress());
  };

  const fetchContract = async () => {
    const res = await fetch(`${BACKEND_BASE}/api/contract`);
    if (!res.ok) throw new Error('Backend not ready or contract not deployed');
    const data = await res.json();
    setContractMeta(data);
    return data;
  };

  const refreshTotals = async (creatorAddr, erc20Addr) => {
    if (!creatorAddr) return;
    const [ethRes, erc20Res] = await Promise.all([
      fetch(`${BACKEND_BASE}/api/total?creator=${creatorAddr}&token=${ZERO}`),
      erc20Addr ? fetch(`${BACKEND_BASE}/api/total?creator=${creatorAddr}&token=${erc20Addr}`) : Promise.resolve(null)
    ]);
    if (ethRes?.ok) {
      const data = await ethRes.json();
      // API 兼容：total（旧明文）或 handle（FHE 句柄）
      if (data.handle) {
        setEncTotalEth(data.handle);
        setTotalEth('0');
      } else if (data.total) {
        setTotalEth(data.total);
      }
    } else {
      setTotalEth('0');
    }
    if (erc20Res && erc20Res.ok) {
      const data = await erc20Res.json();
      if (data.handle) {
        setEncTotalErc20(data.handle);
        setTotalErc20('0');
      } else if (data.total) {
        setTotalErc20(data.total);
      }
    } else {
      setTotalErc20('0');
    }
  };

  const refreshEvents = async (creatorAddr) => {
    if (!creatorAddr) return;
    const res = await fetch(`${BACKEND_BASE}/api/events?creator=${creatorAddr}`);
    if (res.ok) {
      const data = await res.json();
      setEvents(data.events || []);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        await fetchContract();
      } catch (e) {
        // ignore until deploy
      }
    })();
  }, []);

  useEffect(() => {
    if (creator) {
      refreshTotals(creator, erc20);
      refreshEvents(creator);
    }
  }, [creator, erc20]);

  const tipEth = async () => {
    try {
      if (!signer) return connect();
      if (!contractMeta) await fetchContract();
      if (!ethers.isAddress(creator)) return alert('Invalid creator address');
      const c = new ethers.Contract(contractMeta.address, contractMeta.abi, signer);
      setLoading(true);
      const tx = await c.tipETH(creator, { value: ethers.parseEther(amountEth || '0') });
      await tx.wait();
      await refreshTotals(creator, erc20);
      await refreshEvents(creator);
      alert('Tip sent successfully');
    } catch (e) {
      console.error(e);
      alert(e?.shortMessage || e?.message || 'Transaction failed');
    } finally {
      setLoading(false);
    }
  };

  const tipErc20 = async () => {
    try {
      if (!signer) return connect();
      if (!contractMeta) await fetchContract();
      if (!ethers.isAddress(creator)) return alert('Invalid creator address');
      if (!ethers.isAddress(erc20)) return alert('Invalid token address');
      const erc20Abi = [
        'function approve(address spender, uint256 amount) public returns (bool)',
        'function decimals() view returns (uint8)'
      ];
      const c = new ethers.Contract(contractMeta.address, contractMeta.abi, signer);
      const token = new ethers.Contract(erc20, erc20Abi, signer);
      setLoading(true);
      const dec = await token.decimals().catch(() => 18);
      const value = ethers.parseUnits(amountToken || '0', dec);
      const tx1 = await token.approve(contractMeta.address, value);
      await tx1.wait();
      const tx2 = await c.tipERC20(erc20, creator, value);
      await tx2.wait();
      await refreshTotals(creator, erc20);
      await refreshEvents(creator);
      alert('Tip sent successfully');
    } catch (e) {
      console.error(e);
      alert(e?.shortMessage || e?.message || 'Transaction failed');
    } finally {
      setLoading(false);
    }
  };

  const fmt = (v, decimals = 18) => {
    try { return ethers.formatUnits(v, decimals); } catch { return '0'; }
  };

  const totalEthFmt = useMemo(() => fmt(totalEth, 18), [totalEth]);
  const totalErc20Fmt = useMemo(() => fmt(totalErc20, 18), [totalErc20]);

  // FHEVM 实例（公网使用 relayer-sdk，31337 使用 mock）
  const { instance, status } = useFhevm({
    provider: window.ethereum,
    chainId,
    enabled: true,
    initialMockChains: { 31337: 'http://localhost:8545' }
  });

  const canDecrypt = useMemo(() => {
    return instance && signer && (encTotalEth || encTotalErc20);
  }, [instance, signer, encTotalEth, encTotalErc20]);

  const decryptEth = async () => {
    try {
      if (!instance || !signer || !contractMeta?.address || !encTotalEth || encTotalEth === '0x') return;
      const sig = await FhevmDecryptionSignature.loadOrSign(
        instance,
        [contractMeta.address],
        signer,
        storageRef.current
      );
      if (!sig) return alert('签名失败');
      const res = await instance.userDecrypt(
        [{ handle: encTotalEth, contractAddress: contractMeta.address }],
        sig.privateKey,
        sig.publicKey,
        sig.signature,
        sig.contractAddresses,
        sig.userAddress,
        sig.startTimestamp,
        sig.durationDays
      );
      const clear = res[encTotalEth];
      setTotalEth(clear?.toString?.() || String(clear));
    } catch (e) {
      console.error(e);
      alert('解密失败');
    }
  };

  const decryptErc20 = async () => {
    try {
      if (!instance || !signer || !contractMeta?.address || !encTotalErc20 || encTotalErc20 === '0x') return;
      const sig = await FhevmDecryptionSignature.loadOrSign(
        instance,
        [contractMeta.address],
        signer,
        storageRef.current
      );
      if (!sig) return alert('签名失败');
      const res = await instance.userDecrypt(
        [{ handle: encTotalErc20, contractAddress: contractMeta.address }],
        sig.privateKey,
        sig.publicKey,
        sig.signature,
        sig.contractAddresses,
        sig.userAddress,
        sig.startTimestamp,
        sig.durationDays
      );
      const clear = res[encTotalErc20];
      setTotalErc20(clear?.toString?.() || String(clear));
    } catch (e) {
      console.error(e);
      alert('解密失败');
    }
  };

  return (
    <div className="container">
      <h1>On-chain Tipping DApp</h1>
      <div className="card">
        <div className="row">
          <button onClick={connect} disabled={!!account}>{account ? `Connected: ${account.slice(0,6)}...${account.slice(-4)}` : 'Connect Wallet'}</button>
          <span>ChainId: {chainId}</span>
        </div>
        <div className="row">
          <input placeholder="Creator address" value={creator} onChange={e => setCreator(e.target.value)} />
        </div>
      </div>

      <div className="card">
        <h2>Tip ETH</h2>
        <div className="row">
          <input type="text" value={amountEth} onChange={e => setAmountEth(e.target.value)} />
          <button onClick={tipEth} disabled={loading}>Tip</button>
        </div>
        <div className="row small">Total ETH: {totalEthFmt}</div>
        {encTotalEth && encTotalEth !== '0x' && (
          <div className="row">
            <button onClick={decryptEth} disabled={!canDecrypt || status !== 'ready'}>
              解密(ETH) {status !== 'ready' ? `(FHEVM ${status})` : ''}
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Tip ERC20</h2>
        <div className="row">
          <input placeholder="ERC20 address" value={erc20} onChange={e => setErc20(e.target.value)} />
        </div>
        <div className="row">
          <input type="text" value={amountToken} onChange={e => setAmountToken(e.target.value)} />
          <button onClick={tipErc20} disabled={loading}>Tip</button>
        </div>
        <div className="row small">Total (displayed with 18 decimals): {totalErc20Fmt}</div>
        {encTotalErc20 && encTotalErc20 !== '0x' && (
          <div className="row">
            <button onClick={decryptErc20} disabled={!canDecrypt || status !== 'ready'}>
              解密(ERC20) {status !== 'ready' ? `(FHEVM ${status})` : ''}
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <h2>History</h2>
        <div className="events">
          {events.length === 0 && <div>No records</div>}
          {events.map((e, i) => (
            <div className="event" key={i}>
              <div>{e.type} | {e.amount} | {e.token === ZERO ? 'ETH' : e.token}</div>
              <div className="small">from {e.from} → {e.to}</div>
              <div className="small">{e.blockNumber} @ {e.timestamp ? dayjs(e.timestamp * 1000).format('YYYY-MM-DD HH:mm:ss') : '-'}</div>
              <div className="small">tx: {e.txHash}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


