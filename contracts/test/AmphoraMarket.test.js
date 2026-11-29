const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const USDC = (n) => ethers.parseUnits(String(n), 6);
const HYPE = (n) => ethers.parseUnits(String(n), 18);
const PRICE = (usd) => ethers.parseUnits(String(usd), 6) * 10n ** 18n; // raw USDC units per HYPE, 1e18-scaled

async function expectRevert(p, name) {
  try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; }
  throw new Error(`expected revert ${name ?? ""}`);
}
const near = (a, b, tol) => { const d = a > b ? a - b : b - a; expect(d <= tol, `${a} not within ${tol} of ${b}`).to.equal(true); };
const gt = (a, b) => expect(a > b, `${a} <= ${b}`).to.equal(true);
const lt = (a, b) => expect(a < b, `${a} >= ${b}`).to.equal(true);
const skip = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };

describe("AmphoraMarket", () => {
  let owner, guardian, keeper, lender, alice, liq, usdc, hype, feed, m;

  beforeEach(async () => {
    [owner, guardian, keeper, lender, alice, liq] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USD Coin", "USDC", 6);
    hype = await T.deploy("Wrapped HYPE", "WHYPE", 18);
    feed = await (await ethers.getContractFactory("MockFeed")).deploy();
    await feed.set(PRICE(60));
    m = await (await ethers.getContractFactory("AmphoraMarket")).deploy(
      usdc.target, hype.target, feed.target, 5500, 6300, USDC(1_000_000), owner.address, guardian.address, keeper.address
    );
    for (const u of [lender, alice, liq]) {
      await usdc.mint(u.address, USDC(1_000_000));
      await hype.mint(u.address, HYPE(10_000));
      await usdc.connect(u).approve(m.target, ethers.MaxUint256);
      await hype.connect(u).approve(m.target, ethers.MaxUint256);
    }
    await m.connect(lender).supply(USDC(100_000));
  });

  it("supplies, borrows within LTV and repays", async () => {
    await m.connect(alice).supplyCollateral(HYPE(100)); // $6,000
    await m.connect(alice).borrow(USDC(3_000)); // 50% < 55%
    near(await m.debtOf(alice.address), USDC(3_000), 2n);
    await m.connect(alice).repay(alice.address, USDC(10_000)); // capped at debt
    expect(await m.debtOf(alice.address)).to.equal(0n);
    await m.connect(alice).withdrawCollateral(HYPE(100));
  });

  it("blocks borrowing above the depth-aware LTV", async () => {
    await m.connect(alice).supplyCollateral(HYPE(100));
    await expectRevert(m.connect(alice).borrow(USDC(3_400)), "Unhealthy"); // 56.7% > 55%
  });

  it("enforces the supply cap and keeps withdrawals open while paused", async () => {
    await expectRevert(m.connect(lender).supply(USDC(950_000)), "CapExceeded");
    await m.connect(guardian).setPaused(true);
    await expectRevert(m.connect(lender).supply(USDC(1)), "IsPaused");
    await m.connect(lender).withdraw(USDC(10_000));
  });

  it("accrues interest to lenders", async () => {
    await m.connect(alice).supplyCollateral(HYPE(1_000));
    await m.connect(alice).borrow(USDC(30_000));
    await skip(365 * 24 * 3600);
    await m.accrue();
    gt(await m.debtOf(alice.address), USDC(30_000));
    gt(await m.supplyBalanceOf(lender.address), USDC(100_000));
  });

  it("liquidates an unhealthy position with a bonus, capped by the close factor", async () => {
    await m.connect(alice).supplyCollateral(HYPE(100));
    await m.connect(alice).borrow(USDC(3_300)); // 55%
    await expectRevert(m.connect(liq).liquidate(alice.address, USDC(1_000)), "Healthy");
    await feed.set(PRICE(50)); // 66% > 63% threshold
    const before = await hype.balanceOf(liq.address);
    await m.connect(liq).liquidate(alice.address, USDC(10_000)); // capped at 50%
    const seized = (await hype.balanceOf(liq.address)) - before;
    // 1,650 USDC * 1.05 / $50 = 34.65 HYPE
    near(seized, HYPE("34.65"), HYPE("0.01"));
    near(await m.debtOf(alice.address), USDC(1_650), 2n);
  });

  it("socializes bad debt when collateral runs out", async () => {
    await m.connect(alice).supplyCollateral(HYPE(100));
    await m.connect(alice).borrow(USDC(3_300));
    await feed.set(PRICE(10)); // collateral now $1,000 vs $3,300 debt
    await m.connect(liq).liquidate(alice.address, USDC(1_650));
    expect(await m.collateral(alice.address)).to.equal(0n);
    expect(await m.debtOf(alice.address)).to.equal(0n);
    lt(await m.supplyBalanceOf(lender.address), USDC(100_000));
  });

  it("rejects stale prices", async () => {
    await m.connect(alice).supplyCollateral(HYPE(100));
    await skip(2 * 3600);
    await expectRevert(m.connect(alice).borrow(USDC(10)), "StalePrice");
  });

  it("lets the keeper only lower risk, and raising goes through a timelock", async () => {
    await expectRevert(m.connect(keeper).lowerRisk(6000, 6800), "BadParams");
    await m.connect(keeper).lowerRisk(4000, 4800);
    expect(await m.ltvBps()).to.equal(4000n);
    await expectRevert(m.connect(keeper).queueRisk(6000, 6800), "NotAuthorized");
    await m.queueRisk(6000, 6800);
    await expectRevert(m.executeRisk(), "TooEarly");
    await skip(24 * 3600 + 1);
    await m.executeRisk();
    expect(await m.ltvBps()).to.equal(6000n);
    await expectRevert(m.queueRisk(7100, 7800), "BadParams");
  });

  it("resists a first-depositor share inflation attempt", async () => {
    const T = await ethers.getContractFactory("MockToken");
    const u2 = await T.deploy("USD Coin", "USDC", 6);
    const m2 = await (await ethers.getContractFactory("AmphoraMarket")).deploy(u2.target, hype.target, feed.target, 5500, 6300, USDC(1_000_000), owner.address, guardian.address, keeper.address);
    await u2.mint(alice.address, USDC(20_001)); await u2.mint(lender.address, USDC(10_000));
    await u2.connect(alice).approve(m2.target, ethers.MaxUint256); await u2.connect(lender).approve(m2.target, ethers.MaxUint256);
    await m2.connect(alice).supply(1n);
    await u2.connect(alice).transfer(m2.target, USDC(20_000)); // donation does not move accounting
    await m2.connect(lender).supply(USDC(10_000));
    near(await m2.supplyBalanceOf(lender.address), USDC(10_000), 2n);
  });
});

describe("AmphoraMarket hardening", () => {
  let owner, guardian, keeper, alice, bob, usdc, hype, feed, m;
  beforeEach(async () => {
    [owner, guardian, keeper, alice, bob] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USD Coin", "USDC", 6); hype = await T.deploy("Wrapped HYPE", "WHYPE", 18);
    feed = await (await ethers.getContractFactory("MockFeed")).deploy(); await feed.set(PRICE(60));
    m = await (await ethers.getContractFactory("AmphoraMarket")).deploy(usdc.target, hype.target, feed.target, 5500, 6300, USDC(1_000_000), owner.address, guardian.address, keeper.address);
  });

  it("moves ownership only in two steps", async () => {
    await expectRevert(m.connect(alice).proposeOwner(alice.address), "NotAuthorized");
    await m.proposeOwner(alice.address);
    expect(await m.owner()).to.equal(owner.address);
    await expectRevert(m.connect(bob).acceptOwnership(), "NotAuthorized");
    await m.connect(alice).acceptOwnership();
    expect(await m.owner()).to.equal(alice.address);
    await expectRevert(m.connect(owner).setSupplyCap(1), "NotAuthorized");
  });

  it("treats a price stamped in the future as stale", async () => {
    await hype.mint(alice.address, HYPE(10)); await hype.connect(alice).approve(m.target, ethers.MaxUint256);
    await usdc.mint(bob.address, USDC(1000)); await usdc.connect(bob).approve(m.target, ethers.MaxUint256);
    await m.connect(bob).supply(USDC(1000));
    await m.connect(alice).supplyCollateral(HYPE(10));
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    await feed.setAt(PRICE(60), now + 3600);
    await expectRevert(m.connect(alice).borrow(USDC(10)), "StalePrice");
  });

  it("rejects zero addresses at deployment", async () => {
    const F = await ethers.getContractFactory("AmphoraMarket");
    await expectRevert(F.deploy(ethers.ZeroAddress, hype.target, feed.target, 5500, 6300, 1, owner.address, guardian.address, keeper.address), "BadParams");
    await expectRevert(F.deploy(usdc.target, hype.target, feed.target, 5500, 6300, 1, ethers.ZeroAddress, guardian.address, keeper.address), "BadParams");
  });

  it("keeps repay and collateral exit open while paused", async () => {
    await hype.mint(alice.address, HYPE(100)); await hype.connect(alice).approve(m.target, ethers.MaxUint256);
    await usdc.mint(bob.address, USDC(10_000)); await usdc.connect(bob).approve(m.target, ethers.MaxUint256);
    await usdc.mint(alice.address, USDC(10)); await usdc.connect(alice).approve(m.target, ethers.MaxUint256);
    await m.connect(bob).supply(USDC(10_000));
    await m.connect(alice).supplyCollateral(HYPE(100));
    await m.connect(alice).borrow(USDC(1_000));
    await m.connect(guardian).setPaused(true);
    await expectRevert(m.connect(alice).borrow(USDC(1)), "IsPaused");
    await m.connect(alice).repay(alice.address, USDC(2_000));
    await m.connect(alice).withdrawCollateral(HYPE(100));
    await m.connect(bob).withdraw(USDC(5_000));
  });
});
