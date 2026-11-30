const { expect } = require("chai");
const { ethers } = require("hardhat");
const { reenterEveryFunction } = require("./helpers/reenter");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18);
const PX = (usd) => (ethers.parseUnits(String(usd), 6) * 10n ** 36n) / 10n ** 18n;

describe("AmphoraLiquidator", () => {
  let l, morpho, router, coll, loan, owner, keeper, bene, borrower, mallory, M;
  beforeEach(async () => {
    [owner, keeper, bene, borrower, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    coll = await T.deploy("kHYPE", "kHYPE", 18); loan = await T.deploy("USDC", "USDC", 6);
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    l = await (await ethers.getContractFactory("AmphoraLiquidator")).deploy(morpho.target, router.target, keeper.address, bene.address);
    M = { loanToken: loan.target, collateralToken: coll.target, oracle: ethers.ZeroAddress, irm: ethers.ZeroAddress, lltv: E(0.77) };
    await loan.mint(morpho.target, U(1_000_000)); await loan.mint(router.target, U(1_000_000));
    await morpho.setPrice(M, PX(30));
    await coll.mint(borrower.address, E(100));
    await coll.connect(borrower).approve(morpho.target, E(100));
    await morpho.connect(borrower).supplyCollateral(M, E(100), borrower.address, "0x");
    await morpho.connect(borrower).borrow(M, U(2300), 0, borrower.address, borrower.address); // 76.7% LTV
    await morpho.setPrice(M, PX(29)); // 79.3%: liquidatable
  });
  const swap = (inAmt, out) => router.interface.encodeFunctionData("swap", [coll.target, loan.target, inAmt, out]);
  // Seize 20 kHYPE ($580 at the oracle); LIF at 77% LLTV is ~1.074, so Morpho takes ~$540; the router pays $578.
  const run = (signer = keeper, min = 0, data) => l.connect(signer).run(M, borrower.address, E(20), data ?? swap(E(20), U(578)), min);

  it("liquidates with no capital and pays the bonus to the beneficiary", async () => {
    await run(keeper, U(30));
    const got = await loan.balanceOf(bene.address);
    expect(got > U(30) && got < U(45)).to.equal(true);
    expect(await loan.balanceOf(l.target)).to.equal(0n);
    expect(await coll.balanceOf(l.target)).to.equal(0n);
    expect(await coll.allowance(l.target, router.target)).to.equal(0n);
    expect(await loan.allowance(l.target, morpho.target)).to.equal(0n);
  });
  it("refuses runs below the minimum profit", async () => { await rv(run(keeper, U(60)), "TooLittleProfit"); });
  it("reverts when the swap does not cover the repayment", async () => { await rv(run(keeper, 0, swap(E(20), U(500)))); });
  it("cannot liquidate a healthy loan", async () => { await morpho.setPrice(M, PX(30.5)); await rv(run(), "healthy"); });
  it("only the keeper can start one", async () => { await rv(run(mallory), "NotKeeper"); await rv(run(owner), "NotKeeper"); });
  it("the callback is closed outside a run and to anyone but Morpho", async () => {
    await rv(l.connect(mallory).onMorphoLiquidate(1, ethers.AbiCoder.defaultAbiCoder().encode(["address"], [loan.target])), "NotMorpho");
  });
  it("a re-entering router cannot start a second run", async () => {
    await router.setMode(1, l.target, l.interface.encodeFunctionData("run", [M, borrower.address, E(1), "0x", 0]));
    await run();
    expect(await router.reenterSucceeded()).to.equal(false);
  });
  it("a failing router reverts the whole run", async () => { await router.setMode(3, ethers.ZeroAddress, "0x"); await rv(run(), "SwapFailed"); });
  it("admin functions are owner-only", async () => {
    await rv(l.connect(mallory).setKeeper(mallory.address), "NotOwner");
    await rv(l.connect(mallory).setBeneficiary(mallory.address), "NotOwner");
    await rv(l.connect(mallory).transferOwnership(mallory.address), "NotOwner");
    await rv(l.connect(mallory).sweep(loan.target), "NotKeeper");
  });

  // ---- a hostile keeper (or a stolen keeper key) feeding swap data that pays the output to itself ----------------
  it("hostile keeper: diverted swap output cannot repay Morpho, so the run reverts", async () => {
    await router.setMode(4, mallory.address, "0x");
    await rv(run());
    expect(await loan.balanceOf(mallory.address)).to.equal(0n);
  });
  it("a hostile router cannot re-enter any function during a run", async () => {
    await reenterEveryFunction(l, router, () => run());
  });
});
