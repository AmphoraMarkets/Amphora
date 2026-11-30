// Deploy AmphoraMigrator (debt swap on Morpho / HyperLend / HypurrFi and HyperLend/HypurrFi → Morpho moves) to HyperEVM.
// DEPLOYER_KEY=0x… npx hardhat run scripts/deployMigrator.js --network hyperevm
// Then set NEXT_PUBLIC_MIGRATOR=<address> in Vercel.
const { ethers, network } = require("hardhat");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const KYBER_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
const POOLS = [
  ["HyperLend", "0x00A89d7a5A02160f20150EbEA7a2b5E4879A1A8b", "0x4f4d4cA1e0a8A21FE0B460613bEbe917f2eb4326"],
  ["HypurrFi", "0xceCcE0EB9DD2Ef7996e01e25DD70e461F918A14b", "0x895C799a5bbdCb63B80bEE5BD94E7b9138D977d6"]
];

async function main() {
  if (network.config.chainId !== 999) throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE");
  const c = await (await ethers.getContractFactory("AmphoraMigrator")).deploy(MORPHO, KYBER_ROUTER);
  await c.waitForDeployment();
  for (const [name, pool, dp] of POOLS) { await (await c.allowPool(pool, dp)).wait(); console.log("allowed", name); }
  if (process.env.OWNER) { await (await c.setOwner(process.env.OWNER)).wait(); console.log("owner →", process.env.OWNER); }
  console.log("AmphoraMigrator", await c.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
