const { expect } = require("chai");
const { ethers, network } = require("hardhat");

/**
 * Randomized campaigns for the two guards. Each run draws a price, swap sizes and outputs, and sometimes a hostile
 * router (pays someone else, or pulls more than approved). Whatever the keeper sends, after every run:
 *  - nothing is left in the guard contract;
 *  - a run that succeeds started at or under the owner's trigger and ended inside the owner's target band;
 *  - a run that fails changed nothing;
 *  - a hostile router never gets a successful run, and the accomplice never receives anything.
 */
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18), P8 = (n) => ethers.parseUnits(String(n), 8);
const RUNS = Number(process.env.FUZZ_RUNS ?? 40);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const snap = () => network.provider.send("evm_snapshot"), back = (id) => network.provider.send("evm_revert", [id]);
async function ok(p) { try { await (await p).wait(); return true; } catch { return false; } }
const rnd = (r, lo, hi) => lo + r() * (hi - lo);

describe("Fuzz: guards", function () {
  this.timeout(900_000);

  it(`FelixGuard protect (${RUNS} runs)`, async () => {
    const [, keeper, user, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    const usdc = await T.deploy("USDC", "USDC", 6), fe = await T.deploy("feUSD", "feUSD", 18), hype = await T.deploy("WHYPE", "WHYPE", 18);
    const morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    const router = await (await ethers.getContractFactory("MockRouter")).deploy();
    const fx = await (await ethers.getContractFactory("MockFelix")).deploy(hype.target, fe.target);
    const g = await (await ethers.getContractFactory("AmphoraFelixGuard")).deploy(morpho.target, router.target, usdc.target, fe.target, keeper.address);
    await g.allowBranch(0, { bo: fx.target, tm: fx.target, nft: fx.target, feed: fx.target, coll: hype.target });
    await usdc.mint(morpho.target, U(1_000_000)); await usdc.mint(router.target, U(1_000_000)); await fe.mint(router.target, E(1_000_000));
    const ID = 7n;
    await hype.mint(user.address, E(100)); await hype.connect(user).approve(fx.target, E(100));
    await fx.connect(user).open(ID, user.address, E(100), E(2000));
    await fx.connect(user).setAddManager(ID, g.target); await fx.connect(user).setRemoveManagerWithReceiver(ID, g.target, g.target);
    await g.connect(user).setGuard(0, ID, E(1.6), E(1.9), 0, 0, 300);
    const sw = (tin, tout, ain, aout) => router.interface.encodeFunctionData("swap", [tin, tout, ain, aout]);
    const r = rng(77); let wins = 0, hostile = 0;
    for (let i = 0; i < RUNS; i++) {
      const id = await snap();
      const price = rnd(r, 27, 33); await fx.setPrice(E(price.toFixed(6)));
      // Aim near the 1.9 target (sometimes off it), with prices and fills drawn around what is fair.
      const fePerUsd = rnd(r, 0.98, 1.01), sellPx = price * rnd(r, 0.96, 1.01), aim = rnd(r, 1.7, 2.1);
      const flash = Math.max(50, (aim * 2000 - 100 * price) / (aim * fePerUsd - price / sellPx));
      const sell = (flash * rnd(r, 0.995, 1.02)) / sellPx;
      const mode = r() < 0.15 ? 4 : r() < 0.1 ? 2 : 0; // Divert, OverPull or honest
      if (mode) { hostile++; await router.setMode(mode, mallory.address, "0x"); }
      const before = await g.state.staticCall(0, ID);
      const did = await ok(g.connect(keeper).protect(0, ID, U(flash.toFixed(6)), sw(usdc.target, fe.target, U(flash.toFixed(6)), E((flash * fePerUsd).toFixed(6))), E(sell.toFixed(6)), sw(hype.target, usdc.target, E(sell.toFixed(6)), U((sell * sellPx).toFixed(6)))));
      const after = await g.state.staticCall(0, ID);
      for (const t of [usdc, fe, hype]) expect(await t.balanceOf(g.target), `run ${i}: leftovers`).to.equal(0n);
      for (const t of [usdc, fe, hype]) expect(await t.balanceOf(mallory.address), `run ${i}: accomplice paid`).to.equal(0n);
      if (did) {
        wins++;
        expect(mode, `run ${i}: hostile router succeeded`).to.equal(0);
        expect(before[3] <= E(1.6), `run ${i}: acted above the trigger`).to.equal(true);
        expect(after[3] >= E(1.8) && after[3] <= E(2.0), `run ${i}: ICR ${after[3]} outside 1.9 ± 0.1`).to.equal(true);
      } else {
        expect(after[0]).to.equal(before[0]); expect(after[1]).to.equal(before[1]);
      }
      await back(id);
    }
    expect(wins, "the campaign never produced a successful run").to.be.greaterThan(0);
    expect(RUNS - wins, "the campaign never produced a refused run").to.be.greaterThan(0);
    expect(hostile).to.be.greaterThan(0);
    if (process.env.FUZZ_VERBOSE) console.log(`      ${wins} succeeded, ${RUNS - wins} refused, ${hostile} with a hostile router`);
  });

  it(`AaveGuard protect (${RUNS} runs)`, async () => {
    const [, keeper, user, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    const hype = await T.deploy("WHYPE", "WHYPE", 18), usdc = await T.deploy("USDC", "USDC", 6);
    const pool = await (await ethers.getContractFactory("MockAavePool")).deploy();
    await pool.list(hype.target, 18, P8(30), 8000); await pool.list(usdc.target, 6, P8(1), 0);
    const router = await (await ethers.getContractFactory("MockRouter")).deploy();
    const g = await (await ethers.getContractFactory("AmphoraAaveGuard")).deploy(router.target, keeper.address);
    await g.allowPool(pool.target, pool.target);
    await usdc.mint(pool.target, U(1_000_000)); await usdc.mint(router.target, U(1_000_000));
    await hype.mint(user.address, E(100)); await hype.connect(user).approve(pool.target, E(100));
    await pool.connect(user).supply(hype.target, E(100), user.address, 0);
    await pool.connect(user).borrow(usdc.target, U(2000), 2, 0, user.address);
    const aHype = await ethers.getContractAt("PoolToken", (await pool.r(hype.target))[0]);
    await aHype.connect(user).approve(g.target, ethers.MaxUint256);
    await g.connect(user).setGuard(pool.target, hype.target, usdc.target, E(1.15), E(1.5), 0, 0, 300);
    const sw = (ain, aout) => router.interface.encodeFunctionData("swap", [hype.target, usdc.target, ain, aout]);
    const r = rng(99); let wins = 0, hostile = 0;
    for (let i = 0; i < RUNS; i++) {
      const id = await snap();
      const price = rnd(r, 27, 30); await pool.setPrice(hype.target, P8(price.toFixed(6)));
      // Aim near the 1.5 target (sometimes off it), with fills drawn around the oracle price.
      const sellPx = price * rnd(r, 0.96, 1.01), repayCut = rnd(r, 0.985, 1.0), aim = rnd(r, 1.3, 1.7);
      const w = Math.max(1, Math.min(90, (100 * price * 0.8 - 2000 * aim) / (0.8 * price - aim * sellPx * repayCut)));
      const out = w * sellPx;
      const mode = r() < 0.15 ? 4 : r() < 0.1 ? 2 : 0;
      if (mode) { hostile++; await router.setMode(mode, mallory.address, "0x"); }
      const hf0 = await g.healthFactor(pool.target, user.address), a0 = await aHype.balanceOf(user.address);
      const did = await ok(g.connect(keeper).protect(user.address, pool.target, hype.target, usdc.target, U((out * repayCut).toFixed(6)), E(w.toFixed(6)), sw(E(w.toFixed(6)), U(out.toFixed(6)))));
      const hf1 = await g.healthFactor(pool.target, user.address);
      for (const t of [usdc, hype]) expect(await t.balanceOf(g.target), `run ${i}: leftovers`).to.equal(0n);
      for (const t of [usdc, hype]) expect(await t.balanceOf(mallory.address), `run ${i}: accomplice paid`).to.equal(0n);
      if (did) {
        wins++;
        expect(mode, `run ${i}: hostile router succeeded`).to.equal(0);
        expect(hf0 <= E(1.15), `run ${i}: acted above the trigger`).to.equal(true);
        expect(hf1 >= E(1.4) && hf1 <= E(1.6), `run ${i}: HF ${hf1} outside 1.5 ± 0.1`).to.equal(true);
      } else {
        expect(await aHype.balanceOf(user.address)).to.equal(a0);
        expect(hf1).to.equal(hf0);
      }
      await back(id);
    }
    expect(wins, "the campaign never produced a successful run").to.be.greaterThan(0);
    expect(RUNS - wins, "the campaign never produced a refused run").to.be.greaterThan(0);
    expect(hostile).to.be.greaterThan(0);
    if (process.env.FUZZ_VERBOSE) console.log(`      ${wins} succeeded, ${RUNS - wins} refused, ${hostile} with a hostile router`);
  });
});
