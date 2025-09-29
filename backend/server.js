import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { ethers } from 'ethers';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

const RPC_URL = process.env.RPC_URL || 'http://127.0.0.1:8545';
const PORT = process.env.PORT || 3001;

const rootDir = path.join(__dirname, '..');
const deploymentsPath = path.join(rootDir, 'deployments', 'GiveReward.json');

let contractInfo = null;
try {
  if (fs.existsSync(deploymentsPath)) {
    contractInfo = JSON.parse(fs.readFileSync(deploymentsPath, 'utf-8'));
  }
} catch (e) {
  console.error('Failed to read deployments file:', e);
}

const provider = new ethers.JsonRpcProvider(RPC_URL);
let contract = null;
if (contractInfo && contractInfo.address && contractInfo.abi) {
  contract = new ethers.Contract(contractInfo.address, contractInfo.abi, provider);
}

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

app.get('/api/contract', (req, res) => {
  if (!contractInfo) return res.status(500).json({ error: 'Contract not deployed. Run deploy script first.' });
  res.json({ address: contractInfo.address, abi: contractInfo.abi });
});

app.get('/api/total', async (req, res) => {
  try {
    if (!contract) return res.status(500).json({ error: 'Contract not available' });
    const creator = req.query.creator;
    const token = (req.query.token || '0x0000000000000000000000000000000000000000');
    if (!creator || !ethers.isAddress(creator)) return res.status(400).json({ error: 'Invalid creator' });
    if (!ethers.isAddress(token)) return res.status(400).json({ error: 'Invalid token' });
    const iface = new ethers.Interface(contract.interface.fragments);
    const fn = iface.getFunction('getTotalReceived');
    // 判断 ABI 输出类型是否为 bytes32（FHE 句柄）
    const isFhe = fn.outputs?.[0]?.type === 'bytes32';
    const total = await contract.getTotalReceived(creator, token);
    if (isFhe) {
      // 返回句柄用于前端解密
      res.json({ creator, token, handle: total });
    } else {
      res.json({ creator, token, total: total.toString() });
    }
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to query total' });
  }
});

app.get('/api/events', async (req, res) => {
  try {
    if (!contract) return res.status(500).json({ error: 'Contract not available' });
    const creator = req.query.creator;
    const fromBlock = req.query.fromBlock ? Number(req.query.fromBlock) : 0;
    const toBlock = req.query.toBlock ? Number(req.query.toBlock) : 'latest';
    if (!creator || !ethers.isAddress(creator)) return res.status(400).json({ error: 'Invalid creator' });

    const filterEth = contract.filters.TippedETH(null, creator);
    const filterErc20 = contract.filters.TippedERC20(null, creator, null);

    const [logsEth, logsErc20] = await Promise.all([
      contract.queryFilter(filterEth, fromBlock, toBlock),
      contract.queryFilter(filterErc20, fromBlock, toBlock)
    ]);

    const logs = [
      ...logsEth.map(l => ({ type: 'ETH', log: l })),
      ...logsErc20.map(l => ({ type: 'ERC20', log: l }))
    ].sort((a, b) => Number(a.log.blockNumber) - Number(b.log.blockNumber));

    const blocksMap = new Map();
    const ensureBlock = async (blockNumber) => {
      if (blocksMap.has(blockNumber)) return blocksMap.get(blockNumber);
      const b = await provider.getBlock(blockNumber);
      blocksMap.set(blockNumber, b);
      return b;
    };

    const events = await Promise.all(logs.map(async ({ type, log }) => {
      const { blockNumber, transactionHash, args } = log;
      const block = await ensureBlock(blockNumber);
      const timestamp = block?.timestamp ? Number(block.timestamp) : null;
      if (type === 'ETH') {
        const [from, to, amount] = args;
        return {
          type,
          from,
          to,
          amount: amount.toString(),
          token: '0x0000000000000000000000000000000000000000',
          txHash: transactionHash,
          blockNumber: Number(blockNumber),
          timestamp
        };
      } else {
        const [from, to, token, amount] = args;
        return {
          type,
          from,
          to,
          token,
          amount: amount.toString(),
          txHash: transactionHash,
          blockNumber: Number(blockNumber),
          timestamp
        };
      }
    }));

    res.json({ creator, events });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to query events' });
  }
});

app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
});


