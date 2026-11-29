// Deploys one guarded AmphoraMarket. DO NOT run on mainnet before an independent security review.
// Usage: DEPLOYER_KEY=... LOAN=0x.. COLLATERAL=0x.. FEED=0x.. OWNER=0x.. GUARDIAN=0x.. KEEPER=0x.. npx hardhat run scripts/deploy.js --network elysium
const { ethers } = require("hardhat");

async function main() {
  const need = ["LOAN", "COLLATERAL", "FEED", "OWNER", "GUARDIAN", "KEEPER"];
  for (const k of need) if (!process.env[k]) throw new Error(`missing env ${k}`);
  if (process.env.I_HAVE_A_SECURITY_REVIEW !== "yes") throw new Error("Refusing to deploy: set I_HAVE_A_SECURITY_REVIEW=yes after the review is done.");
  const ltv = Number(process.env.LTV_BPS ?? 4500);
  const liq = Number(process.env.LIQ_BPS ?? 5300);
  const cap = BigInt(process.env.SUPPLY_CAP ?? "10000000000"); // 10,000 USDC (6 decimals)
  const F = await ethers.getContractFactory("AmphoraMarket");
  const m = await F.deploy(process.env.LOAN, process.env.COLLATERAL, process.env.FEED, ltv, liq, cap, process.env.OWNER, process.env.GUARDIAN, process.env.KEEPER);
  await m.waitForDeployment();
  console.log("AmphoraMarket", await m.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
