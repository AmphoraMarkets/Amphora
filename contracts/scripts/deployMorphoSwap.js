// Deploy AmphoraMorphoSwap to HyperEVM.
// DEPLOYER_KEY=0x… CONFIRM=yes npx hardhat run scripts/deployMorphoSwap.js --network hyperevm
// Then set NEXT_PUBLIC_MORPHO_SWAP=<address> in Vercel and redeploy the app.
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const KYBER_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  if (process.env.CONFIRM !== "yes") throw new Error("Unaudited helper that users authorize on Morpho. Set CONFIRM=yes once you accept that.");
  const [d] = await ethers.getSigners();
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE");
  const c = await (await ethers.getContractFactory("AmphoraMorphoSwap")).deploy(MORPHO, KYBER_ROUTER);
  await c.waitForDeployment();
  await c.waitForDeployment(); await record("AmphoraMorphoSwap", c, [MORPHO, KYBER_ROUTER]);
  console.log("AmphoraMorphoSwap", await c.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
