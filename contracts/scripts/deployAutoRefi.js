// Deploy AmphoraAutoRefi (cross-lender auto-refinance), AmphoraAutoYield (auto-yield + auto-repay) and
// AmphoraRateOrder (borrow limit orders) to HyperEVM.
// DEPLOYER_KEY=0x… KEEPER=0x… npx hardhat run scripts/deployAutoRefi.js --network hyperevm
// Then set NEXT_PUBLIC_AUTO_REFI and NEXT_PUBLIC_AUTO_YIELD in Vercel.
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const POOLS = [
  ["HyperLend", "0x00A89d7a5A02160f20150EbEA7a2b5E4879A1A8b", "0x4f4d4cA1e0a8A21FE0B460613bEbe917f2eb4326"],
  ["HypurrFi", "0xceCcE0EB9DD2Ef7996e01e25DD70e461F918A14b", "0x895C799a5bbdCb63B80bEE5BD94E7b9138D977d6"]
];

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  const keeper = process.env.KEEPER ?? d.address;
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE · keeper", keeper);
  const r = await (await ethers.getContractFactory("AmphoraAutoRefi")).deploy(MORPHO, keeper);
  await r.waitForDeployment();
  for (const [name, pool, dp] of POOLS) { await (await r.allowPool(pool, dp)).wait(); console.log("refi: allowed", name); }
  await r.waitForDeployment(); await record("AmphoraAutoRefi", r, [MORPHO, keeper]);
  console.log("AmphoraAutoRefi", await r.getAddress());
  const y = await (await ethers.getContractFactory("AmphoraAutoYield")).deploy(MORPHO, keeper);
  await y.waitForDeployment();
  for (const [name, pool] of POOLS) { await (await y.allowPool(pool, true)).wait(); console.log("yield: allowed", name); }
  await y.waitForDeployment(); await record("AmphoraAutoYield", y, [MORPHO, keeper]);
  console.log("AmphoraAutoYield", await y.getAddress());
  const o = await (await ethers.getContractFactory("AmphoraRateOrder")).deploy(MORPHO, keeper);
  await o.waitForDeployment();
  for (const [name, pool, dp] of POOLS) { await (await o.allowPool(pool, dp)).wait(); console.log("orders: allowed", name); }
  await o.waitForDeployment(); await record("AmphoraRateOrder", o, [MORPHO, keeper]);
  console.log("AmphoraRateOrder", await o.getAddress(), "→ NEXT_PUBLIC_RATE_ORDER");
}
main().catch((e) => { console.error(e); process.exit(1); });
