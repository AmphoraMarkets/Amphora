// Deploy AmphoraYieldToHype ("principal stays, interest buys HYPE") and its HYPE price feed (HyperCore oracle
// precompile, perp 159), list the stablecoin vaults lenders may use, then propose the admin Safe as owner.
// DEPLOYER_KEY=0x… KEEPER=0x… VAULTS=0x…,0x… [SAFE=0x…] [CAP_USD=25000] npx hardhat run scripts/deployYieldToHype.js --network hyperevm
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"; // KyberSwap meta-aggregation router (same as the loan tools)
const WHYPE = "0x5555555555555555555555555555555555555555";

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  const keeper = process.env.KEEPER ?? d.address;
  const cap = ethers.parseUnits(process.env.CAP_USD ?? "25000", 6);
  const vaults = (process.env.VAULTS ?? "").split(",").filter(Boolean);
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE · keeper", keeper);
  const feedArgs = [159, 2, 6, 200];
  const f = await (await ethers.getContractFactory("HyperCorePriceFeed")).deploy(...feedArgs);
  await f.waitForDeployment(); await record("HyperCorePriceFeed", f, feedArgs);
  const args = [ROUTER, await f.getAddress(), WHYPE, keeper, cap];
  const y = await (await ethers.getContractFactory("AmphoraYieldToHype")).deploy(...args);
  await y.waitForDeployment(); await record("AmphoraYieldToHype", y, args);
  for (const v of vaults) { await (await y.allowVault(v, true)).wait(); console.log("allowed vault", v); }
  if (process.env.SAFE) { await (await y.transferOwnership(process.env.SAFE)).wait(); console.log("ownership proposed to", process.env.SAFE, "(the Safe must accept)"); }
  console.log("AmphoraYieldToHype", await y.getAddress(), "→ NEXT_PUBLIC_YIELD_TO_HYPE");
}
main().catch((e) => { console.error(e); process.exit(1); });
