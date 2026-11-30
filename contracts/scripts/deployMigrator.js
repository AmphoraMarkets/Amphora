// Deploy AmphoraMigrator (debt swap on Morpho / HyperLend / HypurrFi and HyperLend/HypurrFi → Morpho moves) to HyperEVM.
// DEPLOYER_KEY=0x… npx hardhat run scripts/deployMigrator.js --network hyperevm
// Then set NEXT_PUBLIC_MIGRATOR=<address> in Vercel.
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const KYBER_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
const POOLS = [
  ["HyperLend", "0x00A89d7a5A02160f20150EbEA7a2b5E4879A1A8b", "0x4f4d4cA1e0a8A21FE0B460613bEbe917f2eb4326"],
  ["HypurrFi", "0xceCcE0EB9DD2Ef7996e01e25DD70e461F918A14b", "0x895C799a5bbdCb63B80bEE5BD94E7b9138D977d6"]
];

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE");
  const c = await (await ethers.getContractFactory("AmphoraMigrator")).deploy(MORPHO, KYBER_ROUTER);
  await c.waitForDeployment();
  for (const [name, pool, dp] of POOLS) { await (await c.allowPool(pool, dp)).wait(); console.log("allowed", name); }
  // Felix branches a loan can move into (collateral the branch takes as-is) and the feUSD token they mint.
  await (await c.allowFelixBranch(0, "0x5b271dc20ba7beb8eee276eb4f1644b6a217f0a3", "0x5555555555555555555555555555555555555555")).wait(); console.log("allowed Felix HYPE");
  await (await c.allowFelixBranch(2, "0x3a2a181ab6e4ffb77c87ee201041a0806dadc397", "0xfD739d4e423301CE9385c1fb8850539D657C296D")).wait(); console.log("allowed Felix kHYPE");
  await (await c.setFeUsd("0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70")).wait();
  if (process.env.OWNER) { await (await c.transferOwnership(process.env.OWNER)).wait(); console.log("ownership proposed to", process.env.OWNER, "(they must call acceptOwnership)"); }
  await c.waitForDeployment(); await record("AmphoraMigrator", c, [MORPHO, KYBER_ROUTER]);
  console.log("AmphoraMigrator", await c.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
