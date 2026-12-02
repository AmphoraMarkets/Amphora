require("@nomicfoundation/hardhat-ethers");
require("solidity-coverage");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 500 }, evmVersion: "cancun" } },
  paths: { sources: "./src", tests: "./test", cache: "./cache", artifacts: "./out" },
  networks: {
    // FORK_CHAIN_ID lets a local fork answer with the real chain id (e.g. 99901 for an Elysium rehearsal).
    hardhat: {
      chainId: Number(process.env.FORK_CHAIN_ID || 31337),
      // Hardhat needs a hardfork history for a forked chain id it does not know, or calls at the fork block fail.
      chains: { 999: { hardforkHistory: { cancun: 0 } }, 99901: { hardforkHistory: { cancun: 0 } } }
    },
    // Forks only: a fixed 2 gwei keeps deploy txs above a rising fork base fee (estimates sometimes fell just short).
    localhost: { gasPrice: 2_000_000_000, url: process.env.LOCAL_RPC || "http://127.0.0.1:8545", timeout: 600000 },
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
