// Deploy AmphoraFelixGuard (auto-protect + stop/take for Felix troves) to HyperEVM and whitelist the HYPE and kHYPE
// branches. DEPLOYER_KEY=0x… KEEPER=0x… npx hardhat run scripts/deployFelixGuard.js --network hyperevm
// Then set NEXT_PUBLIC_FELIX_GUARD=<address> in Vercel.
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD";
const KYBER_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
const FEUSD = "0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70";
const BRANCHES = [
  [0, "HYPE", { bo: "0x5b271dc20ba7beb8eee276eb4f1644b6a217f0a3", tm: "0x3100f4e7bda2ed2452d9a57eb30260ab071bbe62", nft: "0x5ad1512e7006fdbd0f3ebb8aa35c5e9234a03aa7", feed: "0x12a1868b89789900e413a6241ca9032dd1873a51", coll: "0x5555555555555555555555555555555555555555" }],
  [2, "kHYPE", { bo: "0x3a2a181ab6e4ffb77c87ee201041a0806dadc397", tm: "0x7c07bb77b1cf9a5b40d92f805c10d90c90957e4a", nft: "0x9d08780deec2270b8296f520b3fb28346abf6036", feed: "0x0a04e685f12e47b22b03c3763add63f1dd73265c", coll: "0xfD739d4e423301CE9385c1fb8850539D657C296D" }]
];

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const [d] = await ethers.getSigners();
  const keeper = process.env.KEEPER ?? d.address;
  console.log("deployer", d.address, ethers.formatEther(await ethers.provider.getBalance(d.address)), "HYPE · keeper", keeper);
  const c = await (await ethers.getContractFactory("AmphoraFelixGuard")).deploy(MORPHO, KYBER_ROUTER, USDC, FEUSD, keeper);
  await c.waitForDeployment();
  for (const [id, name, b] of BRANCHES) { await (await c.allowBranch(id, b)).wait(); console.log("allowed", name); }
  await c.waitForDeployment(); await record("AmphoraFelixGuard", c, [MORPHO, KYBER_ROUTER, USDC, FEUSD, keeper]);
  console.log("AmphoraFelixGuard", await c.getAddress());
}
main().catch((e) => { console.error(e); process.exit(1); });
