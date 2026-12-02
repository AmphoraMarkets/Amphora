const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const DAY = 86400;
const E = (n) => ethers.parseUnits(String(n), 18);
const U = (n) => ethers.parseUnits(String(n), 6);
async function expectRevert(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error("expected revert"); }
const warp = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };
const near = (a, b, tol = 10n) => { const d = a > b ? a - b : b - a; if (d > tol) throw new Error(`${a} != ${b}`); };

describe("AmphoraStaking", () => {
  let tok, usdc, st, safe, alice, bob, carol;
  beforeEach(async () => {
    [safe, alice, bob, carol] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    tok = await T.deploy("Amphora", "AMPH", 18); usdc = await T.deploy("USD Coin", "USDC", 6);
    st = await (await ethers.getContractFactory("AmphoraStaking")).deploy(tok.target, safe.address);
    for (const u of [alice, bob, carol]) { await tok.mint(u.address, E(1000)); await tok.connect(u).approve(st.target, ethers.MaxUint256); }
    await usdc.mint(safe.address, U(1_000_000)); await usdc.approve(st.target, ethers.MaxUint256);
    await tok.mint(safe.address, E(1_000_000)); await tok.approve(st.target, ethers.MaxUint256);
    await st.addRewardToken(usdc.target); await st.addRewardToken(tok.target);
  });

  it("shares revenue pro rata to stake at the time it is added", async () => {
    await st.connect(alice).stake(E(100));
    await st.connect(bob).stake(E(300));
    await st.addReward(usdc.target, U(400));
    near(await st.pending(alice.address, usdc.target), U(100));
    near(await st.pending(bob.address, usdc.target), U(300));
    // A late staker gets nothing from earlier revenue.
    await st.connect(carol).stake(E(400));
    expect(await st.pending(carol.address, usdc.target)).to.equal(0n);
    await st.addReward(usdc.target, U(800));
    near(await st.pending(carol.address, usdc.target), U(400));
    near(await st.pending(alice.address, usdc.target), U(200));
    await st.connect(alice).claim();
    near(await usdc.balanceOf(alice.address), U(200));
    expect(await st.pending(alice.address, usdc.target)).to.equal(0n);
  });

  it("keeps rewards in the staked token apart from the stake (never slashed, never counted as stake)", async () => {
    await st.connect(alice).stake(E(100));
    await st.addReward(tok.target, E(50));
    near(await st.assetsOf(alice.address), E(100), 10n ** 12n);
    await st.slash(E(30), carol.address, "bad debt");
    near(await st.assetsOf(alice.address), E(70), 10n ** 12n);
    near(await st.pending(alice.address, tok.target), E(50), 10n ** 12n);
    const b0 = await tok.balanceOf(alice.address);
    await st.connect(alice).claim();
    near((await tok.balanceOf(alice.address)) - b0, E(50), 10n ** 12n);
  });

  it("enforces the 7-day cooldown and the 2-day window", async () => {
    await st.connect(alice).stake(E(100));
    await expectRevert(st.connect(alice).unstake(ethers.MaxUint256), "NotInWindow");
    await st.connect(alice).startCooldown();
    await warp(6 * DAY);
    await expectRevert(st.connect(alice).unstake(ethers.MaxUint256), "NotInWindow");
    await warp(1 * DAY + 10);
    const b0 = await tok.balanceOf(alice.address);
    await st.connect(alice).unstake(ethers.MaxUint256);
    near((await tok.balanceOf(alice.address)) - b0, E(100), 10n ** 12n);
    expect(await st.sharesOf(alice.address)).to.equal(0n);
    // Window missed: must start again.
    await st.connect(bob).stake(E(10)); await st.connect(bob).startCooldown(); await warp(10 * DAY);
    await expectRevert(st.connect(bob).unstake(ethers.MaxUint256), "NotInWindow");
  });

  it("restarts the cooldown when more is staked", async () => {
    await st.connect(alice).stake(E(100));
    await st.connect(alice).startCooldown(); await warp(7 * DAY + 10);
    await st.connect(alice).stake(E(1));
    await expectRevert(st.connect(alice).unstake(ethers.MaxUint256), "NotInWindow");
  });

  it("slashes every staker by the same share, at most 30%, Safe only", async () => {
    await st.connect(alice).stake(E(100));
    await st.connect(bob).stake(E(300));
    await expectRevert(st.connect(alice).slash(E(1), alice.address, "x"), "Unauthorized");
    await expectRevert(st.slash(E(121), carol.address, "too much"), "TooMuch");
    await st.slash(E(120), carol.address, "bad debt in USDC/USOL");
    expect(await tok.balanceOf(carol.address)).to.equal(E(1120));
    near(await st.assetsOf(alice.address), E(70), 10n ** 12n);
    near(await st.assetsOf(bob.address), E(210), 10n ** 12n);
    // New stake after a slash buys shares at the new price, without diluting earlier stakers.
    await st.connect(carol).stake(E(70));
    near(await st.assetsOf(carol.address), E(70), 10n ** 12n);
    near(await st.assetsOf(alice.address), E(70), 10n ** 12n);
  });

  it("only the Safe adds rewards and reward tokens; rewards need stakers and a listed token", async () => {
    await expectRevert(st.connect(alice).addReward(usdc.target, 1), "Unauthorized");
    await expectRevert(st.addReward(usdc.target, U(1)), "NoStakers");
    await st.connect(alice).stake(E(1));
    const T = await ethers.getContractFactory("MockToken"); const other = await T.deploy("X", "X", 18);
    await expectRevert(st.addReward(other.target, 1), "UnknownReward");
    await expectRevert(st.connect(alice).addRewardToken(other.target), "Unauthorized");
  });

  it("is not skewed by a 1-wei first stake followed by a donation", async () => {
    await st.connect(alice).stake(1n);
    await tok.connect(alice).transfer(st.target, E(100)); // donation does not change totalAssets
    await st.connect(bob).stake(E(10));
    near(await st.assetsOf(bob.address), E(10), 10n ** 6n);
  });

  it("hands ownership over in two steps", async () => {
    await st.transferOwnership(bob.address);
    expect(await st.owner()).to.equal(safe.address);
    await expectRevert(st.connect(carol).acceptOwnership(), "Unauthorized");
    await st.connect(bob).acceptOwnership();
    expect(await st.owner()).to.equal(bob.address);
  });
});
