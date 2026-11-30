const { expect } = require("chai");
const { ethers } = require("hardhat");
const { reenterEveryFunction } = require("./helpers/reenter");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18);
const PX = (usd) => (ethers.parseUnits(String(usd), 6) * 10n ** 36n) / 10n ** 18n;

describe("AmphoraStops", () => {
  let s, morpho, oracle, router, coll, loan, owner, keeper, user, mallory, M, id;
  const setPrice = async (usd) => { await oracle.set(PX(usd)); await morpho.setPrice(M, PX(usd)); };
  const deploy = async (loanToken) => {
    [owner, keeper, user, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    coll = await T.deploy("kHYPE", "kHYPE", 18);
    loan = loanToken ?? (await T.deploy("USDC", "USDC", 6));
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    oracle = await (await ethers.getContractFactory("MockOracle")).deploy();
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    s = await (await ethers.getContractFactory("AmphoraStops")).deploy(morpho.target, router.target, keeper.address);
    M = { loanToken: loan.target, collateralToken: coll.target, oracle: oracle.target, irm: ethers.ZeroAddress, lltv: E(0.77) };
    id = await s.id(M);
    await loan.mint(morpho.target, U(1_000_000)); await loan.mint(router.target, U(1_000_000));
    await setPrice(30);
    await coll.mint(user.address, E(100));
    await coll.connect(user).approve(morpho.target, E(100));
    await morpho.connect(user).supplyCollateral(M, E(100), user.address, "0x");
    await morpho.connect(user).borrow(M, U(1500), 0, user.address, user.address);
    await morpho.connect(user).setAuthorization(s.target, true);
    await s.connect(user).setOrder(M, PX(27), PX(36), 100); // stop $27, take $36, 1% slippage
  };
  const swap = (out) => router.interface.encodeFunctionData("swap", [coll.target, loan.target, E(100), out]);
  const exec = (signer = keeper, out = U(2690)) => s.connect(signer).execute(M, user.address, swap(out));
  beforeEach(async () => { await deploy(); });

  it("stop-loss closes the whole position and returns the rest in the loan token", async () => {
    await setPrice(27);
    const before = await loan.balanceOf(user.address);
    await exec();
    const p = await morpho.position(id, user.address);
    expect(p[1]).to.equal(0n); expect(p[2]).to.equal(0n);
    const gained = (await loan.balanceOf(user.address)) - before;
    expect(gained > U(1180) && gained < U(1200)).to.equal(true); // 2,690 − 1,500 debt
    expect(await loan.balanceOf(s.target)).to.equal(0n);
    expect(await coll.balanceOf(s.target)).to.equal(0n);
    expect((await s.orders(user.address, id))[3]).to.equal(false);
  });
  it("take-profit triggers above the take price", async () => { await setPrice(36.5); await exec(keeper, U(3640)); expect((await morpho.position(id, user.address))[1]).to.equal(0n); });
  it("does nothing between the two prices", async () => { await setPrice(30); await rv(exec(), "NotTriggered"); });
  it("refuses a sale worse than the borrower's slippage", async () => { await setPrice(27); await rv(exec(keeper, U(2600)), "TooLittleOut"); });
  it("needs an order, and cancel removes it", async () => { await s.connect(user).cancel(id); await setPrice(26); await rv(exec(), "NoOrder"); });
  it("an order is used once", async () => { await setPrice(27); await exec(); await rv(exec(), "NoOrder"); });
  it("only the keeper can execute", async () => { await setPrice(27); await rv(exec(mallory), "NotKeeper"); await rv(exec(user), "NotKeeper"); });
  it("rejects bad orders", async () => {
    await rv(s.connect(user).setOrder(M, 0, 0, 100), "BadOrder");
    await rv(s.connect(user).setOrder(M, PX(30), PX(29), 100), "BadOrder");
    await rv(s.connect(user).setOrder(M, PX(27), 0, 0), "BadOrder");
    await rv(s.connect(user).setOrder(M, PX(27), 0, 600), "BadOrder");
  });
  it("the callback is closed to everyone but Morpho during a run", async () => { await rv(s.connect(mallory).onMorphoFlashLoan(1, "0x"), "NotMorpho"); });
  it("a re-entering router cannot start another run", async () => {
    await setPrice(27);
    await router.setMode(1, s.target, s.interface.encodeFunctionData("execute", [M, user.address, "0x"]));
    await exec();
    expect(await router.reenterSucceeded()).to.equal(false);
  });
  it("a failing router reverts and keeps the order", async () => {
    await setPrice(27); await router.setMode(3, ethers.ZeroAddress, "0x");
    await rv(exec(), "SwapFailed");
    expect((await s.orders(user.address, id))[3]).to.equal(true);
  });
  it("works with a USDT-style loan token", async () => {
    await deploy(await (await ethers.getContractFactory("MockUSDT")).deploy());
    await setPrice(27); await exec();
    expect((await morpho.position(id, user.address))[1]).to.equal(0n);
  });
  it("admin functions are owner-only", async () => {
    await rv(s.connect(mallory).setKeeper(mallory.address), "NotOwner");
    await rv(s.connect(mallory).transferOwnership(mallory.address), "NotOwner");
  });

  // ---- a hostile keeper (or a stolen keeper key) feeding swap data that pays the output to itself ----------------
  it("hostile keeper: swap output diverted to the keeper's accomplice reverts, the position stays", async () => {
    await setPrice(27);
    await router.setMode(4, mallory.address, "0x");
    await rv(exec());
    expect(await loan.balanceOf(mallory.address)).to.equal(0n);
    expect(await coll.balanceOf(mallory.address)).to.equal(0n);
  });
  it("a hostile router cannot re-enter any function during a run", async () => {
    await setPrice(27);
    await reenterEveryFunction(s, router, () => exec());
  });
});
