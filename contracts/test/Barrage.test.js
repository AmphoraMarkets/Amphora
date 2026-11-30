const { expect } = require("chai");
const { ethers } = require("hardhat");

// Property: no call from a stranger, with any of a set of hostile arguments, changes who controls a contract
// (owner, pending owner, keeper, beneficiary). Every external function of every contract is called from an outsider,
// then from the owner with zero and junk arguments; admin state may only change in the owner's calls.
const NAMES = ["AmphoraAutoRefi", "AmphoraAaveGuard", "AmphoraAutoYield", "AmphoraFelixGuard", "AmphoraLiquidator", "AmphoraProtector", "AmphoraMigrator", "AmphoraRefinancer", "AmphoraPreLiquidator", "AmphoraStops", "AmphoraRateOrder", "AmphoraMorphoSwap"];
const ROLES = ["owner", "pendingOwner", "keeper", "beneficiary"];

function argsFor(inputs, pick) {
  const v = (t) => {
    if (t.baseType === "array") return t.arrayLength > 0 ? Array.from({ length: t.arrayLength }, () => v(t.arrayChildren)) : [v(t.arrayChildren)];
    if (t.baseType === "tuple") return t.components.map(v);
    if (t.type === "address") return pick.address;
    if (t.type === "bool") return pick.bool;
    if (t.type.startsWith("uint") || t.type.startsWith("int")) return pick.uint;
    if (t.type.startsWith("bytes32")) return ethers.ZeroHash;
    if (t.type.startsWith("bytes")) return pick.bytes;
    if (t.type === "string") return "";
    return 0;
  };
  return inputs.map(v);
}

describe("Barrage: outsiders cannot take control", () => {
  let owner, keeper, mallory, token;
  before(async () => {
    [owner, keeper, mallory] = await ethers.getSigners();
    token = await (await ethers.getContractFactory("MockToken")).deploy("T", "T", 6);
  });

  for (const name of NAMES) {
    it(name, async () => {
      const F = await ethers.getContractFactory(name);
      const inputs = F.interface.deploy.inputs;
      const c = await F.deploy(...inputs.map((i) => (/keeper|beneficiary/i.test(i.name) ? keeper.address : i.type === "address" ? token.target : i.type.startsWith("uint") ? 1 : "0x")));
      const roles = async () => Object.fromEntries(await Promise.all(ROLES.filter((r) => c.interface.getFunction(r, []) ).map(async (r) => [r, await c[r]()])));
      const before = await roles();
      const fns = c.interface.fragments.filter((f) => f.type === "function" && !["view", "pure"].includes(f.stateMutability));
      const picks = [
        { address: mallory.address, uint: 1n, bool: true, bytes: "0x" },
        { address: ethers.ZeroAddress, uint: 0n, bool: false, bytes: "0x" },
        { address: token.target, uint: ethers.MaxUint256, bool: true, bytes: "0xdeadbeef" }
      ];
      let calls = 0;
      for (const f of fns) for (const p of picks) {
        calls++;
        try { await (await c.connect(mallory)[f.format()](...argsFor(f.inputs, p))).wait(); } catch { /* most must revert */ }
      }
      const after = await roles();
      expect(after, `${name}: an outsider changed a role`).to.deep.equal(before);
      // The owner's own junk calls: zero addresses and out-of-range values are refused or harmless.
      for (const f of fns) for (const p of picks) {
        if (f.name === "transferOwnership" || f.name === "acceptOwnership") continue;
        try { await (await c.connect(owner)[f.format()](...argsFor(f.inputs, p))).wait(); } catch { /* validation */ }
      }
      const fin = await roles();
      if ("keeper" in fin) expect(fin.keeper, `${name}: keeper set to zero`).to.not.equal(ethers.ZeroAddress);
      if ("owner" in fin) expect(fin.owner).to.equal(owner.address);
      expect(calls).to.be.greaterThan(0);
    });
  }

  for (const name of NAMES) {
    it(`${name}: the constructor refuses a zero address in every address slot`, async () => {
      const F = await ethers.getContractFactory(name);
      const inputs = F.interface.deploy.inputs;
      const good = inputs.map((i) => (/keeper|beneficiary/i.test(i.name) ? keeper.address : i.type === "address" ? token.target : i.type.startsWith("uint") ? 1 : "0x"));
      for (let k = 0; k < inputs.length; k++) {
        if (inputs[k].type !== "address") continue;
        const args = good.slice(); args[k] = ethers.ZeroAddress;
        let failed = false;
        try { await F.deploy(...args); } catch { failed = true; }
        expect(failed, `${name}: zero ${inputs[k].name} accepted`).to.equal(true);
      }
    });
  }
});
