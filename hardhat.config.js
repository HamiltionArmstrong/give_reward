require('dotenv').config();
require('@nomicfoundation/hardhat-toolbox');
require('@fhevm/hardhat-plugin');

const {
  SEPOLIA_RPC_URL = '',
  PRIVATE_KEY = '',
  SEPOLIA_PRIVATE_KEY = '',
  MNEMONIC = '',
  SEPOLIA_MNEMONIC = '',
  HD_PATH = "m/44'/60'/0'/0",
  ACCOUNT_INDEX = '0',
  ACCOUNTS_COUNT = '1'
} = process.env;

// Build networks dynamically so optional networks don't break validation
const networks = {
  hardhat: {},
  localhost: {
    url: 'http://127.0.0.1:8545'
  }
};

// Resolve accounts preference: MNEMONIC > PRIVATE_KEY
function resolveSepoliaAccounts() {
  const mnemonic = SEPOLIA_MNEMONIC || MNEMONIC;
  const pk = SEPOLIA_PRIVATE_KEY || PRIVATE_KEY;
  if (mnemonic) {
    return {
      mnemonic,
      path: HD_PATH,
      initialIndex: Number(ACCOUNT_INDEX) || 0,
      count: Number(ACCOUNTS_COUNT) || 1
    };
  }
  return pk ? [pk] : [];
}

if (SEPOLIA_RPC_URL) {
  networks.sepolia = {
    url: SEPOLIA_RPC_URL,
    chainId: 11155111,
    accounts: resolveSepoliaAccounts()
  };
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: '0.8.27',
    settings: {
      optimizer: { enabled: true, runs: 800 },
      evmVersion: 'cancun',
    }
  },
  networks: {
    ...networks,
    anvil: {
      url: 'http://localhost:8545',
      chainId: 31337,
    }
  },
  etherscan: {
    apiKey: process.env.ETHERSCAN_API_KEY || ''
  }
};


