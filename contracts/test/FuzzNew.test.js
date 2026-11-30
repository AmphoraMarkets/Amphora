const { expect } = require("chai");
const { ethers, network } = require("hardhat");

/**
 * Randomized campaigns for the newer contracts (AutoRefi, RateOrder, AutoYield, Migrator debt swap). Each run draws
 * random rates / sizes / yields, predicts from first principles whether the action must succeed, and checks the
 * contract agrees and keeps its invariants: nothing left in the contract, only the caller's position changes,
 * debts move one-for-one, principal is never taken.
 */
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18), P8 = (n) => ethers.parseUnits(String(n), 8);
const RUNS = Number(process.env.FUZZ_RUNS ?? 25);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const RAY = (apr) => BigInt(Math.round(apr * 1e9)) * 10n ** 18n;
const px = (usd) => (BigInt(Math.round(usd * 1e6)) * 10n ** 36n) / 10n ** 18n;
async function ok(p) { try { await p; return true; } catch { return false; } }
const skip = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };

describe("Fuzz: newer contracts", function () {
  this.timeout(900_000);
  let T, keeper, users;
  before(async () => { const s = await ethers.getSigners(); keeper = s[1]; users = s.slice(2, 12); T = await ethers.getContractFactory("MockToken"); });

  it(`AutoRefi: moves iff the saving clears the borrower's margin (${RUNS} runs)`, async () => {
    const r = rng(11);
    const usdc = await T.deploy("USDC", "USDC", 6), hype = await T.deploy("HYPE", "HYPE", 18);
    const morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    const P = await ethers.getContractFactory("MockAavePool");
    const a = await P.deploy(), b = await P.deploy();
    for (const p of [a, b]) { await p.list(hype.target, 18, P8(30), 8000); await p.list(usdc.target, 6, P8(1), 0); await usdc.mint(p.target, U(10_000_000)); }
    await usdc.mint(morpho.target, U(10_000_000));
    const ar = await (await ethers.getContractFactory("AmphoraAutoRefi")).deploy(morpho.target, keeper.address);
    await ar.allowPool(a.target, a.target); await ar.allowPool(b.target, b.target);
    for (let i = 0; i < RUNS; i++) {
      const u = users[i % users.length];
      const [from, to] = i % 2 ? [b, a] : [a, b];
      const coll = E(10 + Math.floor(r() * 90)), debt = U(Math.floor(30 * Number(coll / 10n ** 18n) * (0.1 + r() * 0.5)));
      const oldR = 0.01 + r() * 0.1, newR = 0.005 + r() * 0.1, margin = 10 + Math.floor(r() * 200);
      await from.setRate(usdc.target, RAY(oldR)); await to.setRate(usdc.target, RAY(newR));
      await hype.mint(u.address, coll); await hype.connect(u).approve(from.target, coll);
      await from.connect(u).supply(hype.target, coll, u.address, 0); await from.connect(u).borrow(usdc.target, debt, 2, 0, u.address);
      await (await ethers.getContractAt("PoolToken", (await from.r(hype.target))[0])).connect(u).approve(ar.target, ethers.MaxUint256);
      await (await ethers.getContractAt("PoolToken", (await to.r(usdc.target))[1])).connect(u).approveDelegation(ar.target, debt * 2n);
      await ar.connect(u).configure(margin, 86400, true);
      await skip(86401);
      const should = RAY(newR) / 10n ** 9n + BigInt(margin) * 10n ** 14n <= RAY(oldR) / 10n ** 9n;
      const did = await ok(ar.connect(keeper).aaveToAave(u.address, from.target, to.target, hype.target, usdc.target));
      expect(did, `run ${i}: old ${oldR} new ${newR} margin ${margin}`).to.equal(should);
      const vFrom = await ethers.getContractAt("PoolToken", (await from.r(usdc.target))[1]), vTo = await ethers.getContractAt("PoolToken", (await to.r(usdc.target))[1]);
      if (did) { expect(await vFrom.balanceOf(u.address)).to.equal(0n); expect(await vTo.balanceOf(u.address)).to.equal(debt); }
      for (const t of [usdc, hype]) expect(await t.balanceOf(ar.target)).to.equal(0n);
      // Clean up for the next run: repay whatever is left.
      for (const p of [a, b]) { const v = await ethers.getContractAt("PoolToken", (await p.r(usdc.target))[1]); const d = await v.balanceOf(u.address); if (d > 0n) { await usdc.mint(u.address, d); await usdc.connect(u).approve(p.target, d); await p.connect(u).repay(usdc.target, d, 2, u.address); } }
    }
  });

  it(`RateOrder: fills iff rate ≤ cap and the loan stays safe (${RUNS} runs)`, async () => {
    const r = rng(22);
    const usdc = await T.deploy("USDC", "USDC", 6), hype = await T.deploy("HYPE", "HYPE", 18);
    const morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    const pool = await (await ethers.getContractFactory("MockAavePool")).deploy();
    await pool.list(hype.target, 18, P8(30), 8000); await pool.list(usdc.target, 6, P8(1), 0); await usdc.mint(pool.target, U(100_000_000));
    const ro = await (await ethers.getContractFactory("AmphoraRateOrder")).deploy(morpho.target, keeper.address);
    await ro.allowPool(pool.target, pool.target);
    const vd = await ethers.getContractAt("PoolToken", (await pool.r(usdc.target))[1]);
    for (let i = 0; i < RUNS; i++) {
      const u = users[i % users.length];
      const coll = 10 + Math.floor(r() * 90), borrow = Math.floor(coll * 30 * (0.2 + r() * 0.6));
      const rate = 0.01 + r() * 0.1, cap = 0.01 + r() * 0.1;
      await pool.setRate(usdc.target, RAY(rate));
      await hype.mint(u.address, E(coll)); await hype.connect(u).approve(ro.target, E(coll));
      await vd.connect(u).approveDelegation(ro.target, U(borrow));
      const exp = BigInt((await ethers.provider.getBlock("latest")).timestamp + 86400);
      await ro.connect(u).placeAave(pool.target, hype.target, usdc.target, E(coll), U(borrow), BigInt(Math.round(cap * 1e6)) * 10n ** 12n, exp);
      const id = (await ro.count()) - 1n;
      // Health from existing debt + this order, at LT 80%.
      const prevDebt = Number(await vd.balanceOf(u.address)) / 1e6, aT = await ethers.getContractAt("PoolToken", (await pool.r(hype.target))[0]);
      const prevColl = Number(await aT.balanceOf(u.address)) / 1e18;
      const hf = ((prevColl + coll) * 30 * 0.8) / (prevDebt + borrow);
      const should = rate <= cap + 1e-12 && hf >= 1.25;
      const did = await ok(ro.connect(keeper).fill(id));
      expect(did, `run ${i}: rate ${rate} cap ${cap} hf ${hf}`).to.equal(should);
      expect(await usdc.balanceOf(ro.target)).to.equal(0n);
      expect(await hype.balanceOf(ro.target)).to.equal(0n);
    }
  });

  it(`AutoYield: harvest never touches the baseline (${RUNS} runs)`, async () => {
    const r = rng(33);
    const usdc = await T.deploy("USDC", "USDC", 6), hype = await T.deploy("HYPE", "HYPE", 18);
    const morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    const pool = await (await ethers.getContractFactory("MockAavePool")).deploy();
    await pool.list(hype.target, 18, P8(30), 8000); await pool.list(usdc.target, 6, P8(1), 0); await usdc.mint(pool.target, U(100_000_000));
    const ay = await (await ethers.getContractFactory("AmphoraAutoYield")).deploy(morpho.target, keeper.address);
    await ay.allowPool(pool.target, true);
    for (let i = 0; i < RUNS; i++) {
      const u = users[i % users.length];
      const v = await (await ethers.getContractFactory("MockVault")).deploy(usdc.target, `v${i}`);
      const dep = U(1000 + Math.floor(r() * 9000));
      await usdc.mint(u.address, dep); await usdc.connect(u).approve(v.target, dep); await v.connect(u).deposit(dep, u.address);
      await v.connect(u).approve(ay.target, ethers.MaxUint256);
      await hype.mint(u.address, E(100)); await hype.connect(u).approve(pool.target, E(100));
      await pool.connect(u).supply(hype.target, E(100), u.address, 0);
      const vd = await ethers.getContractAt("PoolToken", (await pool.r(usdc.target))[1]);
      if ((await vd.balanceOf(u.address)) === 0n) await pool.connect(u).borrow(usdc.target, U(500), 2, 0, u.address);
      const base = await v.convertToAssets(await v.balanceOf(u.address));
      const minH = U(1 + Math.floor(r() * 50));
      await ay.connect(u).setRepayAave(v.target, pool.target, base, minH, 86400);
      const y = U(Math.floor(r() * 120));
      if (y > 0n) await usdc.mint(v.target, y);
      await skip(86401);
      const h = await ay.harvestable(u.address);
      const should = h > 0n && h >= minH;
      const did = await ok(ay.connect(keeper).harvestToRepay(u.address));
      expect(did, `run ${i}`).to.equal(should);
      const after = await v.convertToAssets(await v.balanceOf(u.address));
      expect(after + 2n >= base, `principal kept: ${after} vs ${base}`).to.equal(true);
      expect(await usdc.balanceOf(ay.target)).to.equal(0n);
    }
  });

  it(`Migrator debt swap: goes through iff the swap covers the debt (${RUNS} runs)`, async () => {
    const r = rng(44);
    const usdc = await T.deploy("USDC", "USDC", 6), usd0 = await T.deploy("USDT0", "USDT0", 6), hype = await T.deploy("HYPE", "HYPE", 18);
    const morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    const router = await (await ethers.getContractFactory("MockRouter")).deploy();
    const mg = await (await ethers.getContractFactory("AmphoraMigrator")).deploy(morpho.target, router.target);
    const Z = ethers.ZeroAddress;
    const mA = { loanToken: usdc.target, collateralToken: hype.target, oracle: "0x0000000000000000000000000000000000000001", irm: Z, lltv: E("0.8") };
    const mB = { loanToken: usd0.target, collateralToken: hype.target, oracle: "0x0000000000000000000000000000000000000002", irm: Z, lltv: E("0.8") };
    for (const m of [mA, mB]) await morpho.setPrice(m, px(30));
    for (const t of [usdc, usd0]) { await t.mint(morpho.target, U(100_000_000)); await t.mint(router.target, U(100_000_000)); }
    for (let i = 0; i < RUNS; i++) {
      const u = users[i % users.length];
      const coll = E(100), debt = U(300 + Math.floor(r() * 1500));
      await hype.mint(u.address, coll); await hype.connect(u).approve(morpho.target, coll);
      await morpho.connect(u).supplyCollateral(mA, coll, u.address, "0x");
      await morpho.connect(u).borrow(mA, debt, 0, u.address, u.address);
      await morpho.connect(u).setAuthorization(mg.target, true);
      const id = await morpho.id(mA); const [, sh] = await morpho.position(id, u.address); const [, , ta, ts] = await morpho.market(id);
      const owed = (sh * (ta + 1n) + (ts + 1000000n) - 1n) / (ts + 1000000n);
      const maxBorrow = debt + U(Math.floor(r() * 20));
      const out = owed + BigInt(Math.floor((r() - 0.4) * 20 * 1e6));
      const swap = router.interface.encodeFunctionData("swap", [usd0.target, usdc.target, maxBorrow, out]);
      const did = await ok(mg.connect(u).morphoDebtSwap(mA, mB, maxBorrow, swap));
      expect(did, `run ${i}: out ${out} owed ${owed}`).to.equal(out >= owed);
      for (const t of [usdc, usd0, hype]) expect(await t.balanceOf(mg.target)).to.equal(0n);
      // Reset: close whatever position is left so the next run starts clean.
      for (const m of [mA, mB]) {
        const mid = await morpho.id(m); const [, s2, c2] = await morpho.position(mid, u.address);
        if (s2 > 0n) { const tok = m === mA ? usdc : usd0; await tok.mint(u.address, U(5000)); await tok.connect(u).approve(morpho.target, U(5000)); await morpho.connect(u).repay(m, 0, s2, u.address, "0x"); }
        if (c2 > 0n) await morpho.connect(u).withdrawCollateral(m, c2, u.address, u.address);
      }
    }
  });
});
