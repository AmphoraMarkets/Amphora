const { expect } = require("chai");
const { ethers } = require("hardhat");
const { reenterEveryFunction } = require("./helpers/reenter");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18), P8 = (n) => ethers.parseUnits(String(n), 8);

describe("AmphoraAaveGuard", () => {
  let g, pool, router, hype, usdc, aHype, owner, keeper, user, mallory, K;
  beforeEach(async () => {
    [owner, keeper, user, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    hype = await T.deploy("WHYPE", "WHYPE", 18); usdc = await T.deploy("USDC", "USDC", 6);
    pool = await (await ethers.getContractFactory("MockAavePool")).deploy();
    await pool.list(hype.target, 18, P8(30), 8000); // LT 80%
    await pool.list(usdc.target, 6, P8(1), 0);
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    g = await (await ethers.getContractFactory("AmphoraAaveGuard")).deploy(router.target, keeper.address);
    await g.allowPool(pool.target, pool.target);
    await usdc.mint(pool.target, U(1_000_000)); await usdc.mint(router.target, U(1_000_000));
    // 100 HYPE ($3,000) supplied, 2,000 USDC borrowed: HF = 2400 / 2000 = 1.2
    await hype.mint(user.address, E(100));
    await hype.connect(user).approve(pool.target, E(100));
    await pool.connect(user).supply(hype.target, E(100), user.address, 0);
    await pool.connect(user).borrow(usdc.target, U(2000), 2, 0, user.address);
    aHype = await ethers.getContractAt("PoolToken", (await pool.r(hype.target))[0]);
    await aHype.connect(user).approve(g.target, ethers.MaxUint256);
    K = await g.key(pool.target, hype.target, usdc.target);
    await g.connect(user).setGuard(pool.target, hype.target, usdc.target, E(1.15), E(1.5), P8(27), P8(40), 100);
  });
  const swap = (inAmt, out) => router.interface.encodeFunctionData("swap", [hype.target, usdc.target, inAmt, out]);
  // At $28.5: HF = 2280/2000 = 1.14. Selling 36.4 HYPE (router pays $1,033) and repaying brings it to ≈1.5.
  const protect = (signer = keeper, w = E(36.4), out = U(1033), repay = U(1030)) => g.connect(signer).protect(user.address, pool.target, hype.target, usdc.target, repay, w, swap(w, out));
  const close = (signer = keeper, out) => g.connect(signer).close(user.address, pool.target, hype.target, usdc.target, swap(E(100), out));

  it("protect: deleverages to the target health and leaves nothing behind", async () => {
    await pool.setPrice(hype.target, P8(28.5));
    await protect();
    const hf = Number(await g.healthFactor(pool.target, user.address)) / 1e18;
    expect(hf).to.be.gt(1.4); expect(hf).to.be.lt(1.6);
    expect(await usdc.balanceOf(g.target)).to.equal(0n);
    expect(await hype.balanceOf(g.target)).to.equal(0n);
  });
  it("protect: not before the trigger", async () => { await rv(protect(), "NotTriggered"); });
  it("protect: refuses to overshoot the target", async () => { await pool.setPrice(hype.target, P8(28.5)); await rv(protect(keeper, E(50), U(1420), U(1415)), "OutsideTarget"); });
  it("protect: refuses a sale under the borrower's slippage", async () => { await pool.setPrice(hype.target, P8(28.5)); await rv(protect(keeper, E(36.4), U(1010), U(1000)), "TooLittleOut"); });
  it("stop: closes the loan and returns the rest in USDC", async () => {
    await pool.setPrice(hype.target, P8(27));
    const before = await usdc.balanceOf(user.address);
    await close(keeper, U(2690));
    const vDebt = await ethers.getContractAt("PoolToken", (await pool.r(usdc.target))[1]);
    expect(await vDebt.balanceOf(user.address)).to.equal(0n);
    expect(await aHype.balanceOf(user.address)).to.equal(0n);
    const got = (await usdc.balanceOf(user.address)) - before;
    expect(got > U(680) && got < U(690)).to.equal(true); // 2,690 − 2,000 − 1 premium
    expect((await g.guards(user.address, K))[5]).to.equal(false);
  });
  it("take-profit closes above the take price", async () => { await pool.setPrice(hype.target, P8(41)); await close(keeper, U(4080)); });
  it("close: not between stop and take", async () => { await rv(close(keeper, U(3000)), "NotTriggered"); });
  it("only the keeper can run", async () => { await pool.setPrice(hype.target, P8(27)); await rv(close(mallory, U(2690)), "NotKeeper"); await rv(close(user, U(2690)), "NotKeeper"); });
  it("only whitelisted pools", async () => {
    await rv(g.connect(user).setGuard(mallory.address, hype.target, usdc.target, E(1.15), E(1.5), 0, 0, 100), "PoolNotAllowed");
  });
  it("rejects unsafe guards", async () => {
    await rv(g.connect(user).setGuard(pool.target, hype.target, usdc.target, E(1.01), E(1.5), 0, 0, 100), "BadGuard");
    await rv(g.connect(user).setGuard(pool.target, hype.target, usdc.target, E(1.2), E(1.25), 0, 0, 100), "BadGuard");
    await rv(g.connect(user).setGuard(pool.target, hype.target, usdc.target, 0, 0, P8(30), P8(29), 100), "BadGuard");
    await rv(g.connect(user).setGuard(pool.target, hype.target, usdc.target, 0, 0, P8(27), 0, 600), "BadGuard");
  });
  it("cancel removes the guard", async () => { await g.connect(user).cancel(K); await pool.setPrice(hype.target, P8(27)); await rv(close(keeper, U(2690)), "NoGuard"); });
  it("the flash callback is closed outside a run", async () => { await rv(g.connect(mallory).executeOperation(usdc.target, 1, 0, g.target, "0x"), "NotActive"); });
  it("a re-entering router cannot start another run", async () => {
    await pool.setPrice(hype.target, P8(27));
    await router.setMode(1, g.target, g.interface.encodeFunctionData("close", [user.address, pool.target, hype.target, usdc.target, "0x"]));
    await close(keeper, U(2690));
    expect(await router.reenterSucceeded()).to.equal(false);
  });
  it("admin functions are owner-only", async () => {
    await rv(g.connect(mallory).allowPool(mallory.address, mallory.address), "NotOwner");
    await rv(g.connect(mallory).setKeeper(mallory.address), "NotOwner");
  });

  // ---- a hostile keeper (or a stolen keeper key) feeding swap data that pays the output to itself ----------------
  it("hostile keeper: swap output diverted to the keeper's accomplice reverts, nothing moves", async () => {
    await pool.setPrice(hype.target, P8(28.5));
    await router.setMode(4, mallory.address, "0x");
    await rv(protect());
    await pool.setPrice(hype.target, P8(27));
    await rv(close(keeper, U(2690)));
    expect(await usdc.balanceOf(mallory.address)).to.equal(0n);
    expect(await hype.balanceOf(mallory.address)).to.equal(0n);
    expect(await aHype.balanceOf(user.address)).to.equal(E(100));
  });
  it("hostile keeper: cannot act on a wallet that never set a guard", async () => {
    await pool.setPrice(hype.target, P8(27));
    await rv(g.connect(keeper).close(mallory.address, pool.target, hype.target, usdc.target, swap(E(1), U(1))), "NoGuard");
  });
  it("a hostile router cannot re-enter any function during a run", async () => {
    await pool.setPrice(hype.target, P8(27));
    await reenterEveryFunction(g, router, () => close(keeper, U(2690)));
  });
});
