// Deploys AmphoraRiskOracle to Elysium. The oracle only publishes numbers and holds no funds,
// so it does not need the market's security-review gate.
//   DEPLOYER_KEY=0x… OWNER=0x… UPDATER=0x… npx hardhat run scripts/deployRiskOracle.js --network elysium
const { ethers } = require("hardhat");
const { record } = require("./lib/record");

async function main() {
  const [d] = await ethers.getSigners();
  const owner = process.env.OWNER || d.address;
  const updater = process.env.UPDATER || d.address;
  const F = await ethers.getContractFactory("AmphoraRiskOracle");
  const o = await F.deploy(owner, updater, 500, 3600); // raises: at most +5pp once an hour
  await o.waitForDeployment();
  await o.waitForDeployment(); await record("AmphoraRiskOracle", o, [owner, updater, 500, 3600]);
  console.log("AmphoraRiskOracle", await o.getAddress(), "owner", owner, "updater", updater);
}
main().catch((e) => { console.error(e); process.exit(1); });
