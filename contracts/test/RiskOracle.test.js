const { expect } = require("chai");
const { ethers, network } = require("hardhat");
const skip = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };
async function expectRevert(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error("expected revert"); }
const R = (ltv, liq, tier = 3, depth = 10_000_000) => ({ safeLtvBps: ltv, liqBps: liq, tier, bidDepth2Usd: depth, updatedAt: 0 });

describe("AmphoraRiskOracle", () => {
  let owner, updater, other, o, HYPE;
  beforeEach(async () => {
    [owner, updater, other] = await ethers.getSigners();
    o = await (await ethers.getContractFactory("AmphoraRiskOracle")).deploy(owner.address, updater.address, 500, 3600);
    HYPE = ethers.keccak256(ethers.toUtf8Bytes("HYPE"));
  });

  it("posts and reads limits; key() matches keccak of the symbol", async () => {
    expect(await o.key("HYPE")).to.equal(HYPE);
    await o.connect(updater).post([HYPE], [R(5800, 6600)]);
    const r = await o.latest(HYPE);
    expect(r.safeLtvBps).to.equal(5800n); expect(r.liqBps).to.equal(6600n); expect(r.tier).to.equal(3n);
    expect(await o.safeLtvBps(HYPE, 3600)).to.equal(5800n);
    expect(await o.assetCount()).to.equal(1n);
  });

  it("only the updater posts; owner can rotate it", async () => {
    await expectRevert(o.connect(other).post([HYPE], [R(5000, 5800)]), "NotAuthorized");
    await o.setUpdater(other.address);
    await o.connect(other).post([HYPE], [R(5000, 5800)]);
    await expectRevert(o.connect(updater).post([HYPE], [R(5000, 5800)]), "NotAuthorized");
  });

  it("lowers instantly but rate-limits raises", async () => {
    await o.connect(updater).post([HYPE], [R(5000, 5800)]);
    await o.connect(updater).post([HYPE], [R(3000, 3800)]); // drop: instant
    expect((await o.latest(HYPE)).safeLtvBps).to.equal(3000n);
    await o.connect(updater).post([HYPE], [R(7000, 7800)]); // jump: clamped to +5pp
    let r = await o.latest(HYPE);
    expect(r.safeLtvBps).to.equal(3500n); expect(r.liqBps).to.equal(4300n);
    await o.connect(updater).post([HYPE], [R(7000, 7800)]); // within cooldown: held
    expect((await o.latest(HYPE)).safeLtvBps).to.equal(3500n);
    await skip(3601);
    await o.connect(updater).post([HYPE], [R(7000, 7800)]);
    expect((await o.latest(HYPE)).safeLtvBps).to.equal(4000n);
  });

  it("goes stale for readers after maxAge and rejects bad values", async () => {
    await o.connect(updater).post([HYPE], [R(5000, 5800)]);
    await skip(7200);
    expect(await o.safeLtvBps(HYPE, 3600)).to.equal(0n);
    await expectRevert(o.connect(updater).post([HYPE], [R(7100, 7900)]), "BadParams");
    await expectRevert(o.connect(updater).post([HYPE], [R(5000, 4000)]), "BadParams");
  });

  it("moves ownership in two steps", async () => {
    await o.proposeOwner(other.address);
    await expectRevert(o.connect(updater).acceptOwnership(), "NotAuthorized");
    await o.connect(other).acceptOwnership();
    expect(await o.owner()).to.equal(other.address);
  });

  it("rejects bad constructor parameters, mismatched batches and impossible limits", async () => {
    const F = await ethers.getContractFactory("AmphoraRiskOracle");
    await expectRevert(F.deploy(ethers.ZeroAddress, updater.address, 500, 3600), "BadParams");
    await expectRevert(F.deploy(owner.address, updater.address, 0, 3600), "BadParams");
    await expectRevert(F.deploy(owner.address, updater.address, 2_001, 3600), "BadParams");
    await expectRevert(o.connect(updater).post([HYPE], []), "BadParams");
    await expectRevert(o.connect(updater).post([HYPE], [R(7100, 7500)]), "BadParams");
    await expectRevert(o.connect(updater).post([HYPE], [R(6000, 6000)]), "BadParams");
    await expectRevert(o.connect(updater).post([HYPE], [R(5000, 10_000)]), "BadParams");
    await expectRevert(o.connect(updater).post([HYPE], [R(5000, 6000, 4)]), "BadParams");
  });
  it("an unknown or stale asset reads as 0; only the owner sets the updater or proposes an owner", async () => {
    expect(await o.safeLtvBps(ethers.keccak256(ethers.toUtf8Bytes("NOPE")), 3600)).to.equal(0n);
    await o.connect(updater).post([HYPE], [R(5000, 6000)]);
    await skip(7200);
    expect(await o.safeLtvBps(HYPE, 3600)).to.equal(0n);
    await expectRevert(o.connect(other).setUpdater(other.address), "NotAuthorized");
    await expectRevert(o.connect(other).proposeOwner(other.address), "NotAuthorized");
  });
});
