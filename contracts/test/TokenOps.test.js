const { expect } = require("chai");
const { ethers } = require("hardhat");

async function rv(p, msg) { try { await (await p).wait(); } catch (e) { if (msg) expect(e.message).to.include(msg); return; } throw new Error(`expected revert ${msg ?? ""}`); }
const M = { Normal: 0, ReturnFalse: 1, Revert: 2, NoReturn: 3, StrictApprove: 4, ZeroOnly: 5 };

// Every Amphora contract moves tokens only through TokenOps; these are its edge cases.
describe("TokenOps", () => {
  let h, t, a, b;
  beforeEach(async () => {
    [a, b] = await ethers.getSigners();
    h = await (await ethers.getContractFactory("TokenOpsHarness")).deploy();
    t = await (await ethers.getContractFactory("OddToken")).deploy();
  });

  it("approve: normal, no-return (USDT style) and non-zero → non-zero via a reset to 0", async () => {
    await h.approve(t.target, b.address, 5);
    expect(await t.allowance(h.target, b.address)).to.equal(5n);
    await t.setMode(M.NoReturn); await h.approve(t.target, b.address, 6);
    expect(await t.allowance(h.target, b.address)).to.equal(6n);
    await t.setMode(M.StrictApprove); await h.approve(t.target, b.address, 7);
    expect(await t.allowance(h.target, b.address)).to.equal(7n);
  });
  it("approve: a token that returns false or reverts on every approve is refused", async () => {
    await t.setMode(M.ReturnFalse); await rv(h.approve(t.target, b.address, 5), "approve 0");
    await t.setMode(M.Revert); await rv(h.approve(t.target, b.address, 5), "approve 0");
  });
  it("approve: the reset to 0 works but the token still refuses the amount", async () => {
    await t.setMode(M.ZeroOnly); await rv(h.approve(t.target, b.address, 5), "approve");
    expect(await t.allowance(h.target, b.address)).to.equal(0n);
  });
  it("pull: works with normal and no-return tokens, refuses false and reverts", async () => {
    await t.mint(a.address, 100);
    await h.pull(t.target, a.address, 10);
    await t.setMode(M.NoReturn); await h.pull(t.target, a.address, 10);
    expect(await t.balanceOf(h.target)).to.equal(20n);
    await t.setMode(M.ReturnFalse); await rv(h.pull(t.target, a.address, 10), "pull");
    await t.setMode(M.Revert); await rv(h.pull(t.target, a.address, 10), "pull");
  });
  it("sweep: sends the whole balance, does nothing when empty, refuses false and reverts", async () => {
    await h.sweep(t.target, b.address); // empty: no call
    await t.mint(h.target, 50);
    await h.sweep(t.target, b.address);
    expect(await t.balanceOf(b.address)).to.equal(50n);
    await t.mint(h.target, 5); await t.setMode(M.NoReturn); await h.sweep(t.target, b.address);
    await t.mint(h.target, 5); await t.setMode(M.ReturnFalse); await rv(h.sweep(t.target, b.address), "sweep");
    await t.setMode(M.Revert); await rv(h.sweep(t.target, b.address), "sweep");
  });
});
