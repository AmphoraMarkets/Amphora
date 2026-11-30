require("@nomicfoundation/hardhat-ethers");
require("solidity-coverage");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 500 }, evmVersion: "cancun" } },
  paths: { sources: "./src", tests: "./test", cache: "./cache", artifacts: "./out" },
  networks: {
    localhost: { url: "http://127.0.0.1:8545", timeout: 600000 },
    hyperevm: {
      url: process.env.HYPEREVM_RPC || "https://rpc.hyperliquid.xyz/evm",
      chainId: 999,
      accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : []
    },
    elysium: {
      url: process.env.ELYSIUM_RPC || "https://rpc.elysium.kinetiq.xyz",
      chainId: 99901,
      accounts: process.env.DEPLOYER_KEY ? [process.env.DEPLOYER_KEY] : []
    }
  }
};
