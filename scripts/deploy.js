const { ethers, artifacts } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  const Contract = await ethers.getContractFactory("GiveReward");
  const contract = await Contract.deploy();
  await contract.waitForDeployment();

  console.log("GiveReward deployed at:", await contract.getAddress());

  const outDir = path.join(__dirname, "..", "deployments");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const network = await deployer.provider.getNetwork();
  const build = {
    address: await contract.getAddress(),
    network: network.name,
    chainId: Number(network.chainId),
    abi: (await artifacts.readArtifact("GiveReward")).abi
  };
  fs.writeFileSync(path.join(outDir, "GiveReward.json"), JSON.stringify(build, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});


