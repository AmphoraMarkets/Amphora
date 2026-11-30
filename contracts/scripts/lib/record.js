// Records each deployed contract (address, constructor args, network) in deployments/<network>.json so deployAll.js
// can resume, verify the source and push the addresses to Vercel.
const fs = require("fs");
const path = require("path");
const { network } = require("hardhat");

async function record(name, contract, args) {
  const dir = path.join(__dirname, "..", "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${process.env.DEPLOY_TAG || network.name}.json`);
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const tx = contract.deploymentTransaction();
  all[name] = { address: await contract.getAddress(), args: args.map(String), tx: tx ? tx.hash : null, at: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
}
module.exports = { record };
