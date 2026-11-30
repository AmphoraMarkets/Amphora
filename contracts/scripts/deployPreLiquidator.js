// Deploy AmphoraPreLiquidator (the soft-liquidation keeper) to HyperEVM.
// DEPLOYER_KEY=0x… KEEPER=0x… BENEFICIARY=0x… npx hardhat run scripts/deployPreLiquidator.js --network hyperevm
// Then set PRE_LIQUIDATOR=<address> and KEEPER_PRIVATE_KEY (the KEEPER's key) in Vercel. It holds no user funds:
// it only runs Morpho pre-liquidations users opted into and sends the bonus to BENEFICIARY.
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const KYBER_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  const keeper = process.env.KEEPER ?? d.address, bene = process.env.BENEFICIARY ?? d.address;
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE · keeper", keeper, "· beneficiary", bene);
  const c = await (await ethers.getContractFactory("AmphoraPreLiquidator")).deploy(KYBER_ROUTER, keeper, bene);
  await c.waitForDeployment();
  await c.waitForDeployment(); await record("AmphoraPreLiquidator", c, [KYBER_ROUTER, keeper, bene]);
  console.log("AmphoraPreLiquidator", await c.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
