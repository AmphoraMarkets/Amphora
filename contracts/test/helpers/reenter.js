const { expect } = require("chai");
const { ethers, network } = require("hardhat");

/**
 * During a real run, a hostile router tries to call every state-changing function of the contract (with harmless
 * arguments). Each attempt must fail on the reentrancy lock. Chain state is restored between attempts.
 */
async function reenterEveryFunction(c, router, runFlow, readOnly = []) {
  const fns = c.interface.fragments.filter((f) => f.type === "function" && !["view", "pure"].includes(f.stateMutability));
  const junk = (t) => t.baseType === "array" ? [] : t.baseType === "tuple" ? t.components.map(junk) : t.type === "address" ? ethers.ZeroAddress : t.type === "bool" ? false : t.type.startsWith("bytes32") ? ethers.ZeroHash : t.type.startsWith("bytes") ? "0x" : t.type === "string" ? "" : 0;
  let tried = 0;
  for (const f of fns) {
    const snap = await network.provider.send("evm_snapshot");
    await router.setMode(1, c.target, c.interface.encodeFunctionData(f, f.inputs.map(junk)));
    await runFlow().catch(() => {});
    // `readOnly`: functions that only read (not view because a price feed updates its cache), safe to call anytime.
    if (await router.reentered() && !readOnly.includes(f.name)) { tried++; expect(await router.reenterSucceeded(), `${f.name} re-entered`).to.equal(false); }
    await network.provider.send("evm_revert", [snap]);
  }
  expect(tried, "the flow never reached the router").to.be.greaterThan(0);
}
module.exports = { reenterEveryFunction };
