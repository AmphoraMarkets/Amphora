const { expect } = require("chai");
const { ethers } = require("hardhat");
const { reenterEveryFunction } = require("./helpers/reenter");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18);

describe("AmphoraPreLiquidator", () => {
  let k, keeper, bene, mallory, owner, coll, loan, router, pl;
  beforeEach(async () => {
    [owner, keeper, bene, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    coll = await T.deploy("kHYPE", "kHYPE", 18); loan = await T.deploy("USDC", "USDC", 6);
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    k = await (await ethers.getContractFactory("AmphoraPreLiquidator")).deploy(await router.getAddress(), keeper.address, bene.address);
    // Seizes 10 kHYPE, wants 280 USDC back; the router pays 300 USDC for 10 kHYPE.
    pl = await (await ethers.getContractFactory("MockPreLiquidation")).deploy(await coll.getAddress(), await loan.getAddress(), E(10), U(280));
    await coll.mint(await pl.getAddress(), E(100));
    await loan.mint(await router.getAddress(), U(10_000));
  });
  const swap = (inAmt, out) => router.interface.encodeFunctionData("swap", [coll.target, loan.target, inAmt, out]);
  const run = (signer, minProfit = 0, data) => k.connect(signer).run(pl.target, mallory.address, 1, coll.target, loan.target, data ?? swap(E(10), U(300)), minProfit);

  it("runs a pre-liquidation, keeps the spread and pays the beneficiary", async () => {
    await run(keeper, U(19));
    expect(await loan.balanceOf(bene.address)).to.equal(U(20));
    expect(await loan.balanceOf(k.target)).to.equal(0n);
    expect(await coll.balanceOf(k.target)).to.equal(0n);
    expect(await loan.allowance(k.target, pl.target)).to.equal(0n);
    expect(await coll.allowance(k.target, router.target)).to.equal(0n);
  });
  it("sweeps leftover collateral when the swap uses less than was seized", async () => {
    await run(keeper, 0, swap(E(9.9), U(300)));
    expect(await coll.balanceOf(bene.address)).to.equal(E(0.1));
  });
  it("only the keeper can start one", async () => { await rv(run(mallory), "NotKeeper"); await rv(run(owner), "NotKeeper"); });
  it("refuses unprofitable runs", async () => { await rv(run(keeper, U(25)), "TooLittleProfit"); });
  it("reverts when the swap does not cover the repayment", async () => { await rv(run(keeper, 0, swap(E(10), U(200)))); });
  it("the callback cannot be called directly or by another contract", async () => {
    await rv(k.connect(mallory).onPreLiquidate(0, "0x"), "NotActive");
  });
  it("a failing router reverts the whole run", async () => { await router.setMode(3, ethers.ZeroAddress, "0x"); await rv(run(keeper), "SwapFailed"); });
  it("a re-entering router cannot start a second run", async () => {
    await router.setMode(1, k.target, k.interface.encodeFunctionData("run", [pl.target, mallory.address, 1, coll.target, loan.target, "0x", 0]));
    await run(keeper);
    expect(await router.reenterSucceeded()).to.equal(false);
  });
  it("admin functions are owner-only", async () => {
    await rv(k.connect(mallory).setKeeper(mallory.address), "NotOwner");
    await rv(k.connect(mallory).setBeneficiary(mallory.address), "NotOwner");
    await rv(k.connect(mallory).transferOwnership(mallory.address), "NotOwner");
    await rv(k.connect(mallory).sweep(loan.target), "NotKeeper");
    await k.setKeeper(mallory.address);
    expect(await k.keeper()).to.equal(mallory.address);
  });
  it("a hostile router cannot re-enter any function during a run", async () => {
    await reenterEveryFunction(k, router, () => run(keeper));
  });
});
