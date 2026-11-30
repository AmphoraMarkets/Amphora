const { expect } = require("chai");
const { ethers } = require("hardhat");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18);
const PX = (usd) => (ethers.parseUnits(String(usd), 6) * 10n ** 36n) / 10n ** 18n;
const APR = (pct) => (ethers.parseUnits(String(pct), 16)) / (365n * 86400n); // percent APR -> per-second WAD

describe("AmphoraRefinancer", () => {
  let r, morpho, oracle, irm, coll, loan, other, owner, keeper, user, mallory, A, B, C, idA, idB, idC;
  const open = async (borrowUsd) => {
    await coll.mint(user.address, E(100));
    await coll.connect(user).approve(morpho.target, E(100));
    await morpho.connect(user).supplyCollateral(A, E(100), user.address, "0x");
    await morpho.connect(user).borrow(A, U(borrowUsd), 0, user.address, user.address);
  };
  beforeEach(async () => {
    [owner, keeper, user, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    coll = await T.deploy("kHYPE", "kHYPE", 18); loan = await T.deploy("USDC", "USDC", 6); other = await T.deploy("UBTC", "UBTC", 8);
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    oracle = await (await ethers.getContractFactory("MockOracle")).deploy();
    irm = await (await ethers.getContractFactory("MockIrm")).deploy();
    r = await (await ethers.getContractFactory("AmphoraRefinancer")).deploy(morpho.target, keeper.address);
    A = { loanToken: loan.target, collateralToken: coll.target, oracle: oracle.target, irm: irm.target, lltv: E(0.77) };
    B = { ...A, lltv: E(0.625) };
    C = { ...A, collateralToken: other.target, lltv: E(0.86) };
    [idA, idB, idC] = [await r.id(A), await r.id(B), await r.id(C)];
    await oracle.set(PX(30));
    for (const m of [A, B, C]) await morpho.setPrice(m, PX(30));
    await irm.set(A, APR(8)); await irm.set(B, APR(4)); await irm.set(C, APR(1));
    await loan.mint(morpho.target, U(1_000_000));
    await open(1500); // 50% LTV in A
    await morpho.connect(user).setAuthorization(r.target, true);
    await r.connect(user).setRule([idA, idB], 100, 6000);
  });
  const move = (signer = keeper, src = A, dst = B) => r.connect(signer).refinance(src, dst, user.address);

  it("moves the whole loan to the cheaper approved market", async () => {
    await move();
    const a = await morpho.position(idA, user.address), b = await morpho.position(idB, user.address);
    expect(a[1]).to.equal(0n); expect(a[2]).to.equal(0n);
    expect(b[2]).to.equal(E(100));
    expect(b[1] > 0n).to.equal(true);
    expect(await loan.balanceOf(r.target)).to.equal(0n);
    expect(await coll.balanceOf(r.target)).to.equal(0n);
  });
  it("refuses when the saving is below the borrower's gap", async () => {
    await irm.set(B, APR(7.5));
    await rv(move(), "NotCheaper");
  });
  it("counts the rate after this debt is added", async () => {
    // +4 points per 1,000 USDC borrowed: A (1,500 borrowed) is at 14%; B is 8% now but would be 14% with this loan.
    await irm.setSlope(APR(4) / U(1000));
    await irm.set(B, APR(8));
    expect(await r.rateWith(B, 0) < await r.rateWith(A, 0)).to.equal(true);
    await rv(move(), "NotCheaper");
  });
  it("refuses an LTV above the borrower's limit", async () => {
    await r.connect(user).setRule([idA, idB], 100, 4000);
    await rv(move(), "LtvTooHigh");
  });
  it("only moves between markets the borrower approved", async () => {
    await r.connect(user).setRule([idA, idC], 100, 6000);
    await rv(move(), "NotApproved");
    await r.connect(user).cancel();
    await rv(move(), "NotApproved");
  });
  it("only within the same collateral and loan token", async () => {
    await r.connect(user).setRule([idA, idC], 100, 9000);
    await rv(move(keeper, A, C), "Mismatch");
  });
  it("Morpho's LLTV still applies in the new market", async () => {
    await r.connect(user).setRule([idA, idB], 100, 9000);
    await morpho.connect(user).borrow(A, U(600), 0, user.address, user.address); // 70% LTV, above B's 62.5%
    await rv(move());
  });
  it("only the keeper can run it", async () => { await rv(move(mallory), "NotKeeper"); await rv(move(user), "NotKeeper"); });
  it("rejects unsafe rules", async () => {
    await rv(r.connect(user).setRule([idA], 100, 6000), "BadRule");
    await rv(r.connect(user).setRule([idA, idB], 5, 6000), "BadRule");
    await rv(r.connect(user).setRule([idA, idB], 100, 9600), "BadRule");
  });
  it("a new rule replaces the old market set", async () => {
    await r.connect(user).setRule([idB, idC], 100, 6000);
    expect(await r.approved(user.address, idA)).to.equal(false);
    expect((await r.marketsOf(user.address)).length).to.equal(2);
  });
  it("the flash-loan callback is closed to everyone but Morpho", async () => {
    await rv(r.connect(mallory).onMorphoFlashLoan(1, "0x"), "NotMorpho");
  });
  it("admin functions are owner-only", async () => {
    await rv(r.connect(mallory).setKeeper(mallory.address), "NotOwner");
    await rv(r.connect(mallory).transferOwnership(mallory.address), "NotOwner");
  });

  // ---- edge cases -------------------------------------------------------------------------------------------------
  it("refuses a move from a market where the wallet has no debt", async () => {
    await r.connect(user).setRule([idA, idB], 100, 6000);
    await rv(move(keeper, B, A), "NoDebt");
  });
  it("refuses moving to the same market", async () => { await rv(move(keeper, A, A), "Mismatch"); });
  it("refuses a market the wallet never approved, and everything after it cancels", async () => {
    await rv(move(keeper, A, { ...A, lltv: E(0.5) }), "NotApproved");
    await r.connect(user).cancel();
    await rv(move(), "NotApproved");
  });
  it("rule bounds: market count, gap and max LTV", async () => {
    await rv(r.connect(user).setRule([idA], 100, 6000), "BadRule");
    await rv(r.connect(user).setRule([idA, idB], 5, 6000), "BadRule");
    await rv(r.connect(user).setRule([idA, idB], 6000, 6000), "BadRule");
    await rv(r.connect(user).setRule([idA, idB], 100, 900), "BadRule");
    await rv(r.connect(user).setRule([idA, idB], 100, 9600), "BadRule");
    await rv(r.connect(user).setRule(Array(11).fill(idA), 100, 6000), "BadRule");
  });
  it("the constructor refuses zero addresses", async () => {
    const F = await ethers.getContractFactory("AmphoraRefinancer");
    await rv(F.deploy(ethers.ZeroAddress, keeper.address), "zero address");
    await rv(F.deploy(morpho.target, ethers.ZeroAddress), "zero address");
  });
});
