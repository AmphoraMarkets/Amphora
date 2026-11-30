const { expect } = require("chai");
const { ethers, network } = require("hardhat");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18), P8 = (n) => ethers.parseUnits(String(n), 8);
const YEAR = 365 * 86400;
const RAY = (apr) => BigInt(Math.round(apr * 1e9)) * 10n ** 18n;
const PERSEC = (apr) => BigInt(Math.round((apr / YEAR) * 1e18));
const px = (usd) => (BigInt(Math.round(usd * 1e6)) * 10n ** 36n) / 10n ** 18n;

describe("AmphoraRateOrder", () => {
  let ro, morpho, irm, oracle, pool, usdc, hype, keeper, alice, mallory, m, exp;
  beforeEach(async () => {
    [, keeper, alice, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USDC", "USDC", 6); hype = await T.deploy("HYPE", "HYPE", 18);
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    irm = await (await ethers.getContractFactory("MockIrm")).deploy();
    oracle = await (await ethers.getContractFactory("MockOracle")).deploy(); await oracle.set(px(30));
    pool = await (await ethers.getContractFactory("MockAavePool")).deploy();
    await pool.list(hype.target, 18, P8(30), 8000); await pool.list(usdc.target, 6, P8(1), 0); await usdc.mint(pool.target, U(1_000_000));
    m = { loanToken: usdc.target, collateralToken: hype.target, oracle: oracle.target, irm: irm.target, lltv: E("0.77") };
    await morpho.setPrice(m, px(30)); await usdc.mint(morpho.target, U(1_000_000));
    ro = await (await ethers.getContractFactory("AmphoraRateOrder")).deploy(morpho.target, keeper.address);
    await ro.allowPool(pool.target, pool.target);
    await hype.mint(alice.address, E(100)); await hype.connect(alice).approve(ro.target, ethers.MaxUint256);
    exp = BigInt((await ethers.provider.getBlock("latest")).timestamp + 7 * 86400);
  });
  it("Morpho: fills once the rate is at or under the cap", async () => {
    await morpho.connect(alice).setAuthorization(ro.target, true);
    await ro.connect(alice).placeMorpho(m, E(100), U(1500), E(0.05), exp);
    await irm.set(m, PERSEC(0.08));
    await rv(ro.connect(keeper).fill(0), "RateTooHigh");
    await irm.set(m, PERSEC(0.04));
    await ro.connect(keeper).fill(0);
    expect(await usdc.balanceOf(alice.address)).to.equal(U(1500));
    const [, , coll] = await morpho.position(await morpho.id(m), alice.address);
    expect(coll).to.equal(E(100));
    await rv(ro.connect(keeper).fill(0), "Closed");
  });
  it("Aave: fills with credit delegation and keeps health ≥ 1.25", async () => {
    const vd = await ethers.getContractAt("PoolToken", (await pool.r(usdc.target))[1]);
    await vd.connect(alice).approveDelegation(ro.target, U(5000));
    await pool.setRate(usdc.target, RAY(0.03));
    await ro.connect(alice).placeAave(pool.target, hype.target, usdc.target, E(100), U(2100), E(0.05), exp); // health 2400/2100 < 1.25
    await rv(ro.connect(keeper).fill(0), "Unsafe");
    await ro.connect(alice).placeAave(pool.target, hype.target, usdc.target, E(100), U(1500), E(0.05), exp);
    await ro.connect(keeper).fill(1);
    expect(await usdc.balanceOf(alice.address)).to.equal(U(1500));
    expect(await usdc.balanceOf(ro.target)).to.equal(0n);
  });
  it("cancel, expiry, keeper-only, ownership", async () => {
    await ro.connect(alice).placeMorpho(m, E(1), U(10), E(0.05), exp);
    await rv(ro.connect(mallory).cancel(0), "NotYours");
    await rv(ro.connect(mallory).fill(0), "NotKeeper");
    await ro.connect(alice).cancel(0);
    await rv(ro.connect(keeper).fill(0), "Closed");
    await ro.connect(alice).placeMorpho(m, E(1), U(10), E(0.05), exp);
    await network.provider.send("evm_increaseTime", [8 * 86400]); await network.provider.send("evm_mine");
    await rv(ro.connect(keeper).fill(1), "Expired");
    await rv(ro.connect(alice).placeAave(mallory.address, hype.target, usdc.target, 1, 1, 1, exp + 10n ** 9n), "PoolNotAllowed");
    await rv(ro.connect(alice).placeMorpho(m, 0, 1, 1, exp + 10n ** 9n), "BadOrder");
  });

  it("Aave orders: empty, zero-rate and already-expired orders are refused", async () => {
    const exp = BigInt((await ethers.provider.getBlock("latest")).timestamp) + 3600n;
    await rv(ro.connect(alice).placeAave(pool.target, hype.target, usdc.target, 0, U(1), E(0.05), exp), "BadOrder");
    await rv(ro.connect(alice).placeAave(pool.target, hype.target, usdc.target, E(1), 0, E(0.05), exp), "BadOrder");
    await rv(ro.connect(alice).placeAave(pool.target, hype.target, usdc.target, E(1), U(1), 0, exp), "BadOrder");
    await rv(ro.connect(alice).placeAave(pool.target, hype.target, usdc.target, E(1), U(1), E(0.05), 1), "BadOrder");
  });
});
