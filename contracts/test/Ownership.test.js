const { expect } = require("chai");
const { ethers } = require("hardhat");

// Every Amphora contract with an owner hands it over in two steps: propose, then accept. A wrong address proposes
// nothing that can be used, and the old owner can cancel or re-propose until the transfer is accepted.
const NAMES = ["AmphoraAutoRefi", "AmphoraAaveGuard", "AmphoraAutoYield", "AmphoraFelixGuard", "AmphoraLiquidator", "AmphoraProtector", "AmphoraMigrator", "AmphoraRefinancer", "AmphoraPreLiquidator", "AmphoraStops", "AmphoraRateOrder"];

const reverts = async (p) => { let failed = false; try { await (await p).wait?.(); } catch { failed = true; } expect(failed, "expected a revert").to.equal(true); };

describe("Two-step ownership", () => {
  let owner, next, mallory, token;
  before(async () => {
    [owner, next, mallory] = await ethers.getSigners();
    token = await (await ethers.getContractFactory("MockToken")).deploy("T", "T", 6);
  });

  for (const name of NAMES) {
    it(`${name}: propose, accept, and nobody else can`, async () => {
      const F = await ethers.getContractFactory(name);
      const inputs = F.interface.deploy.inputs;
      const args = inputs.map((i) => (i.type === "address" ? token.target : i.type.startsWith("uint") ? 1 : i.type === "bool" ? false : "0x"));
      // Keeper / beneficiary arguments need an EOA in some constructors; the token address is fine for the rest.
      const c = await F.deploy(...args.map((a, k) => (/keeper|beneficiary/i.test(inputs[k].name) ? owner.address : a)));
      expect(await c.owner()).to.equal(owner.address);

      await reverts(c.connect(mallory).transferOwnership(mallory.address));
      await c.transferOwnership(mallory.address); // a mistake…
      await c.transferOwnership(next.address);    // …fixed before anyone accepts
      await reverts(c.connect(mallory).acceptOwnership());
      expect(await c.owner()).to.equal(owner.address); // still the old owner until accepted
      expect(await c.pendingOwner()).to.equal(next.address);

      const rc = await (await c.connect(next).acceptOwnership()).wait();
      const ev = rc.logs.map((l) => { try { return c.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "OwnershipTransferred");
      expect([ev.args[0], ev.args[1]]).to.deep.equal([owner.address, next.address]);
      expect(await c.owner()).to.equal(next.address);
      expect(await c.pendingOwner()).to.equal(ethers.ZeroAddress);
      await reverts(c.connect(next).acceptOwnership()); // nothing pending any more
      await reverts(c.transferOwnership(owner.address)); // the old owner has no power left
    });
  }
});
