const { expect } = require("chai");
const { ethers } = require("hardhat");
const { reenterEveryFunction } = require("./helpers/reenter");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18);

describe("AmphoraFelixGuard", () => {
  let g, fx, morpho, router, usdc, fe, hype, owner, keeper, user, mallory;
  const ID = 7n;
  beforeEach(async () => {
    [owner, keeper, user, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USDC", "USDC", 6); fe = await T.deploy("feUSD", "feUSD", 18); hype = await T.deploy("WHYPE", "WHYPE", 18);
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    fx = await (await ethers.getContractFactory("MockFelix")).deploy(hype.target, fe.target);
    g = await (await ethers.getContractFactory("AmphoraFelixGuard")).deploy(morpho.target, router.target, usdc.target, fe.target, keeper.address);
    await g.allowBranch(0, { bo: fx.target, tm: fx.target, nft: fx.target, feed: fx.target, coll: hype.target });
    await usdc.mint(morpho.target, U(1_000_000)); await usdc.mint(router.target, U(1_000_000)); await fe.mint(router.target, E(1_000_000));
    // 100 HYPE at $30 = $3,000 backing 2,000 feUSD: ICR 1.5
    await hype.mint(user.address, E(100)); await hype.connect(user).approve(fx.target, E(100));
    await fx.connect(user).open(ID, user.address, E(100), E(2000));
    await fx.connect(user).setAddManager(ID, g.target);
    await fx.connect(user).setRemoveManagerWithReceiver(ID, g.target, g.target);
    await g.connect(user).setGuard(0, ID, E(1.6), E(1.9), E(25), E(40), 100);
  });
  const sw = (tin, tout, ain, aout) => router.interface.encodeFunctionData("swap", [tin, tout, ain, aout]);
  // Repay 700 feUSD bought with 700 flash USDC, sell 20 HYPE for 712 USDC → ICR (80·30)/1300 = 1.85
  const protect = (who = keeper, flash = U(700), feOut = E(700), sell = E(20), usdcOut = U(712)) =>
    g.connect(who).protect(0, ID, flash, sw(usdc.target, fe.target, flash, feOut), sell, sw(hype.target, usdc.target, sell, usdcOut));
  const empty = async () => { for (const t of [usdc, fe, hype]) expect(await t.balanceOf(g.target)).to.equal(0n); };

  it("protect: repays with collateral back to about the target", async () => {
    await protect();
    const [, , , icr] = await g.state.staticCall(0, ID);
    expect(Number(icr) / 1e18).to.be.closeTo(1.9, 0.11);
    expect(await usdc.balanceOf(user.address)).to.equal(U(12));
    await empty();
  });
  it("protect: not before the trigger", async () => { await fx.setPrice(E(40)); await rv(protect(), "NotTriggered"); });
  it("protect: refuses to overshoot the target", async () => { await rv(protect(keeper, U(1000), E(1000), E(30), U(1010)), "OutsideTarget"); });
  it("protect: refuses a bad feUSD price", async () => { await rv(protect(keeper, U(700), E(690)), "TooLittleOut"); });
  it("protect: refuses a collateral sale under the oracle minus slippage", async () => { await rv(protect(keeper, U(700), E(700), E(20), U(590)), "TooLittleOut"); });
  it("protect: reverts when the sale cannot repay the flash loan", async () => { await rv(protect(keeper, U(700), E(700), E(20), U(699)), "Shortfall"); });
  it("only the keeper runs it", async () => { await rv(protect(mallory), "NotKeeper"); });
  it("only the trove owner sets or cancels a guard", async () => {
    await rv(g.connect(mallory).setGuard(0, ID, E(1.6), E(1.9), 0, 0, 100), "NotTroveOwner");
    await rv(g.connect(mallory).cancelGuard(0, ID), "NotTroveOwner");
  });
  it("rejects bad guards", async () => {
    await rv(g.connect(user).setGuard(0, ID, E(1.6), E(1.65), 0, 0, 100), "BadGuard");
    await rv(g.connect(user).setGuard(0, ID, 0, 0, 0, 0, 100), "BadGuard");
    await rv(g.connect(user).setGuard(0, ID, 0, 0, E(40), E(30), 100), "BadGuard");
    await rv(g.connect(user).setGuard(0, ID, 0, 0, E(25), 0, 600), "BadGuard");
    await rv(g.connect(user).setGuard(9, ID, 0, 0, E(25), 0, 100), "BranchNotAllowed");
  });
  it("a trove that changed hands voids the guard", async () => {
    await fx.connect(user).transferOwnership(ID, mallory.address);
    await rv(protect(), "NotTroveOwner");
  });
  it("needs to be the trove's managers", async () => {
    await fx.connect(user).setRemoveManagerWithReceiver(ID, g.target, user.address);
    await rv(protect(), "NotManager");
  });
  it("stop: closes the trove and returns the rest in USDC", async () => {
    await fx.setPrice(E(25));
    // 2,000 feUSD of debt: flash 2,010 USDC → 2,010 feUSD; sell 100 HYPE at $25 for 2,480 USDC.
    await g.connect(keeper).close(0, ID, U(2010), sw(usdc.target, fe.target, U(2010), E(2010)), sw(hype.target, usdc.target, E(100), U(2480)));
    expect(Number((await fx.t(ID)).status)).to.equal(2);
    expect(await usdc.balanceOf(user.address)).to.equal(U(470));
    expect(await fe.balanceOf(user.address)).to.equal(E(10));
    await empty();
    expect((await g.guards(0, ID)).active).to.equal(false);
  });
  it("take: closes at the take-profit price", async () => {
    await fx.setPrice(E(40));
    await g.connect(keeper).close(0, ID, U(2010), sw(usdc.target, fe.target, U(2010), E(2010)), sw(hype.target, usdc.target, E(100), U(3980)));
    expect(await usdc.balanceOf(user.address)).to.equal(U(1970));
  });
  it("close: not between stop and take", async () => {
    await rv(g.connect(keeper).close(0, ID, U(2010), "0x", "0x"), "NotTriggered");
  });
  it("a failing router reverts the whole run", async () => {
    await router.setMode(3, ethers.ZeroAddress, "0x");
    await rv(protect(), "SwapFailed");
  });
  it("the flash callback cannot be called directly", async () => { await rv(g.onMorphoFlashLoan(1, "0x"), "NotMorpho"); });

  // ---- a hostile keeper (or a stolen keeper key) feeding swap data that pays the output to itself ----------------
  it("hostile keeper: swap output diverted to the keeper's accomplice reverts, the trove is untouched", async () => {
    const before = await g.state.staticCall(0, ID);
    await router.setMode(4, mallory.address, "0x");
    await rv(protect());
    for (const t of [usdc, fe, hype]) expect(await t.balanceOf(mallory.address)).to.equal(0n);
    const after = await g.state.staticCall(0, ID);
    expect(after[0]).to.equal(before[0]); expect(after[1]).to.equal(before[1]);
  });
  it("a hostile router cannot re-enter any function during a run", async () => {
    await reenterEveryFunction(g, router, () => protect(), ["state"]);
  });
});
