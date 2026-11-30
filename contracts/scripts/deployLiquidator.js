// Deploy AmphoraLiquidator (Morpho liquidations, bonus to the treasury) to HyperEVM.
// DEPLOYER_KEY=0x… KEEPER=0x… BENEFICIARY=0x… npx hardhat run scripts/deployLiquidator.js --network hyperevm
// Then set LIQUIDATOR=<address> in Vercel (KEEPER_PRIVATE_KEY is shared with the other keepers).
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const KYBER_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  const keeper = process.env.KEEPER ?? d.address, bene = process.env.BENEFICIARY ?? d.address;
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE · keeper", keeper, "· beneficiary", bene);
  const c = await (await ethers.getContractFactory("AmphoraLiquidator")).deploy(MORPHO, KYBER_ROUTER, keeper, bene);
  await c.waitForDeployment();
  await c.waitForDeployment(); await record("AmphoraLiquidator", c, [MORPHO, KYBER_ROUTER, keeper, bene]);
  console.log("AmphoraLiquidator", await c.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
