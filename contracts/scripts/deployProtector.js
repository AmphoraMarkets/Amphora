// Deploy AmphoraProtector (auto-protect) to HyperEVM.
// DEPLOYER_KEY=0x… KEEPER=0x… npx hardhat run scripts/deployProtector.js --network hyperevm
// Then set NEXT_PUBLIC_PROTECTOR=<address> (and KEEPER_PRIVATE_KEY if not set yet) in Vercel. It holds no funds
// between transactions and can only act within each borrower's own on-chain settings.
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const KYBER_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  const keeper = process.env.KEEPER ?? d.address;
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE · keeper", keeper);
  const c = await (await ethers.getContractFactory("AmphoraProtector")).deploy(MORPHO, KYBER_ROUTER, keeper);
  await c.waitForDeployment();
  await c.waitForDeployment(); await record("AmphoraProtector", c, [MORPHO, KYBER_ROUTER, keeper]);
  console.log("AmphoraProtector", await c.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
