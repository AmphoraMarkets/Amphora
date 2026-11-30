const { expect } = require("chai");
const { ethers } = require("hardhat");
const { reenterEveryFunction } = require("./helpers/reenter");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18);
// Price of 1 collateral (18 decimals) in loan units (6 decimals), Morpho's 1e36 scale.
const PX = (usd) => (ethers.parseUnits(String(usd), 6) * 10n ** 36n) / 10n ** 18n;

describe("AmphoraProtector", () => {
  let p, morpho, oracle, router, coll, loan, owner, keeper, user, mallory, M, id;
  const deploy = async (loanToken) => {
    [owner, keeper, user, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    coll = await T.deploy("kHYPE", "kHYPE", 18);
    loan = loanToken ?? (await T.deploy("USDC", "USDC", 6));
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    oracle = await (await ethers.getContractFactory("MockOracle")).deploy();
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    p = await (await ethers.getContractFactory("AmphoraProtector")).deploy(morpho.target, router.target, keeper.address);
    M = { loanToken: loan.target, collateralToken: coll.target, oracle: oracle.target, irm: ethers.ZeroAddress, lltv: E(0.77) };
    id = await p.id(M);
    await loan.mint(morpho.target, U(1_000_000));
    await loan.mint(router.target, U(1_000_000));
    await setPrice(30);
    // 100 kHYPE at $30, 2,100 USDC borrowed: 70% LTV.
    await coll.mint(user.address, E(100));
    await coll.connect(user).approve(morpho.target, E(100));
    await morpho.connect(user).supplyCollateral(M, E(100), user.address, "0x");
    await morpho.connect(user).borrow(M, U(2100), 0, user.address, user.address);
    await morpho.connect(user).setAuthorization(p.target, true);
    await p.connect(user).setProtection(M, 7200, 6000, 100);
  };
  const setPrice = async (usd) => { await oracle.set(PX(usd)); await morpho.setPrice(M, PX(usd)); };
  const swap = (inAmt, out) => router.interface.encodeFunctionData("swap", [coll.target, loan.target, inAmt, out]);
  // At $28.5 the loan is at 73.7%. Selling 34.513 kHYPE at $28.4 and repaying brings it to 60%.
  const W = E(34.513), R = U(980);
  const protect = (signer = keeper, w = W, out = U(980.17), r = R) => p.connect(signer).protect(M, user.address, r, w, swap(w, out));

  beforeEach(async () => { await deploy(); });

  it("deleverages to the target and leaves nothing behind", async () => {
    await setPrice(28.5);
    expect(Number(await p.ltvBps(M, user.address))).to.be.gte(7300);
    await protect();
    const ltv = Number(await p.ltvBps(M, user.address));
    expect(ltv).to.be.gte(5900); expect(ltv).to.be.lte(6100);
    expect(await loan.balanceOf(p.target)).to.equal(0n);
    expect(await coll.balanceOf(p.target)).to.equal(0n);
    expect(await coll.allowance(p.target, router.target)).to.equal(0n);
  });
  it("does nothing below the trigger", async () => { await rv(protect(), "NotTriggered"); });
  it("needs the user's settings, and cancel removes them", async () => {
    await setPrice(28.5);
    await p.connect(user).cancel(id);
    await rv(protect(), "NotProtected");
  });
  it("refuses to sell more than needed", async () => {
    await setPrice(28.5);
    await rv(protect(keeper, E(45), U(1278)), "OutsideTarget");
  });
  it("refuses a swap worse than the user's slippage", async () => {
    await setPrice(28.5);
    await rv(protect(keeper, W, U(960)), "TooLittleOut");
  });
  it("only the keeper can run it", async () => {
    await setPrice(28.5);
    await rv(protect(mallory), "NotKeeper");
    await rv(protect(user), "NotKeeper");
  });
  it("rejects unsafe settings", async () => {
    await rv(p.connect(user).setProtection(M, 7700, 6000, 100), "BadConfig");  // trigger at LLTV
    await rv(p.connect(user).setProtection(M, 7200, 6800, 100), "BadConfig");  // target too close
    await rv(p.connect(user).setProtection(M, 7200, 6000, 0), "BadConfig");
    await rv(p.connect(user).setProtection(M, 7200, 6000, 600), "BadConfig");
  });
  it("the flash-loan callback is closed to everyone but Morpho during a run", async () => {
    await rv(p.connect(mallory).onMorphoFlashLoan(1, "0x"), "NotMorpho");
  });
  it("a re-entering router cannot start another run", async () => {
    await setPrice(28.5);
    await router.setMode(1, p.target, p.interface.encodeFunctionData("protect", [M, user.address, R, W, "0x"]));
    await protect();
    expect(await router.reenterSucceeded()).to.equal(false);
  });
  it("a failing router reverts everything", async () => {
    await setPrice(28.5);
    await router.setMode(3, ethers.ZeroAddress, "0x");
    await rv(protect(), "SwapFailed");
    expect(Number(await p.ltvBps(M, user.address))).to.be.gte(7300);
  });
  it("works with a USDT-style loan token", async () => {
    await deploy(await (await ethers.getContractFactory("MockUSDT")).deploy());
    await setPrice(28.5);
    await protect();
    const ltv = Number(await p.ltvBps(M, user.address));
    expect(ltv).to.be.gte(5900); expect(ltv).to.be.lte(6100);
  });
  it("admin functions are owner-only", async () => {
    await rv(p.connect(mallory).setKeeper(mallory.address), "NotOwner");
    await rv(p.connect(mallory).transferOwnership(mallory.address), "NotOwner");
  });

  // ---- a hostile keeper (or a stolen keeper key) feeding swap data that pays the output to itself ----------------
  it("hostile keeper: swap output diverted to the keeper's accomplice reverts", async () => {
    await setPrice(28.5);
    await router.setMode(4, mallory.address, "0x");
    await rv(protect());
    expect(await loan.balanceOf(mallory.address)).to.equal(0n);
    expect(await coll.balanceOf(mallory.address)).to.equal(0n);
  });
  it("a hostile router cannot re-enter any function during a run", async () => {
    await setPrice(28.5);
    await reenterEveryFunction(p, router, () => protect());
  });
});
