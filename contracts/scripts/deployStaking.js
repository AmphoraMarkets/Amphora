// Deploy AmphoraStaking (safety module) once the Amphora token exists, owned by the Amphora Safe from the start, with
// USDC and the token itself listed as reward tokens (the Safe lists them: run that step from the Safe afterwards).
// DEPLOYER_KEY=0x… TOKEN=0x… SAFE=0x… npx hardhat run scripts/deployStaking.js --network hyperevm
const { ethers, network } = require("hardhat");
const { record } = require("./lib/record");

async function main() {
  if (network.config.chainId !== 999 && process.env.REHEARSAL !== "1") throw new Error("Use --network hyperevm");
  const token = process.env.TOKEN, safe = process.env.SAFE;
  if (!token || !safe) throw new Error("TOKEN and SAFE are required");
  const t = new ethers.Contract(token, ["function symbol() view returns (string)", "function decimals() view returns (uint8)"], ethers.provider);
  console.log("token", await t.symbol(), await t.decimals());
  const args = [token, safe];
  const s = await (await ethers.getContractFactory("AmphoraStaking")).deploy(...args);
  await s.waitForDeployment(); await record("AmphoraStaking", s, args);
  console.log("AmphoraStaking", await s.getAddress(), "owner", await s.owner(), "→ NEXT_PUBLIC_STAKING");
  console.log("Next, from the Safe: addRewardToken(USDC 0xb88339CB7199b77E23DB6E890353E22632Ba630f) and addRewardToken(TOKEN).");
}
main().catch((e) => { console.error(e); process.exit(1); });
