const { expect } = require("chai");
const { ethers, network } = require("hardhat");

/**
 * Stateful fuzzing: random sequences of user, keeper and market actions. After every step the
 * accounting invariants must hold, whether the action succeeded or reverted.
 */
const SEEDS = (process.env.FUZZ_SEEDS ?? "1,2,3,4").split(",").map(Number);
const STEPS = Number(process.env.FUZZ_STEPS ?? 200);

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const USDC = (n) => ethers.parseUnits(String(n), 6);
const HYPE = (n) => ethers.parseUnits(String(n), 18);
const PRICE = (usd) => ethers.parseUnits(usd.toFixed(6), 6) * 10n ** 18n;
const big = (r, max) => (max <= 0n ? 0n : (BigInt(Math.floor(r() * 1e9)) * max) / 1_000_000_000n);

async function ok(p) { try { await p; return true; } catch { return false; } }

const campaign = { liquidations: 0 };
after(() => expect(campaign.liquidations > 0, "no liquidation succeeded across the whole campaign").to.equal(true));

for (const seed of SEEDS) {
  describe(`AmphoraMarket invariants · seed ${seed}`, function () {
    this.timeout(600_000);
    it(`holds across ${STEPS} random actions`, async () => {
      const r = rng(seed);
      const [owner, guardian, keeper, ...rest] = await ethers.getSigners();
      const users = rest.slice(0, 6);
      const T = await ethers.getContractFactory("MockToken");
      const usdc = await T.deploy("USD Coin", "USDC", 6);
      const hype = await T.deploy("Wrapped HYPE", "WHYPE", 18);
      const feed = await (await ethers.getContractFactory("MockFeed")).deploy();
      let px = 60;
      await feed.set(PRICE(px));
      const m = await (await ethers.getContractFactory("AmphoraMarket")).deploy(usdc.target, hype.target, feed.target, 5500, 6300, USDC(5_000_000), owner.address, guardian.address, keeper.address);
      for (const u of users) {
        await usdc.mint(u.address, USDC(2_000_000)); await hype.mint(u.address, HYPE(50_000));
        await usdc.connect(u).approve(m.target, ethers.MaxUint256); await hype.connect(u).approve(m.target, ethers.MaxUint256);
      }
      const stats = {};
      const count = (k, s) => { stats[k] = stats[k] ?? [0, 0]; stats[k][s ? 0 : 1]++; };

      async function check(step, action) {
        const ctx = `seed ${seed} step ${step} after ${action}`;
        const [tsa, tss, tba, tbs, res, ltv, liq] = await Promise.all([m.totalSupplyAssets(), m.totalSupplyShares(), m.totalBorrowAssets(), m.totalBorrowShares(), m.reserves(), m.ltvBps(), m.liqThresholdBps()]);
        let sumSS = 0n, sumBS = 0n, sumColl = 0n, sumDebt = 0n, sumBal = 0n;
        for (const u of users) {
          const [ss, bs, c, d, b] = await Promise.all([m.supplyShares(u.address), m.borrowShares(u.address), m.collateral(u.address), m.debtOf(u.address), m.supplyBalanceOf(u.address)]);
          sumSS += ss; sumBS += bs; sumColl += c; sumDebt += d; sumBal += b;
        }
        expect(sumSS, `${ctx}: supply shares`).to.equal(tss);
        expect(sumBS, `${ctx}: borrow shares`).to.equal(tbs);
        expect(await hype.balanceOf(m.target), `${ctx}: collateral held`).to.equal(sumColl);
        const cash = await usdc.balanceOf(m.target);
        const owed = tsa + res > tba ? tsa + res - tba : 0n;
        expect(cash >= owed, `${ctx}: cash ${cash} < owed ${owed}`).to.equal(true);
        const diff = sumDebt > tba ? sumDebt - tba : tba - sumDebt;
        expect(diff <= BigInt(users.length + 1), `${ctx}: debt sum ${sumDebt} vs total ${tba}`).to.equal(true);
        expect(sumBal <= tsa, `${ctx}: lender balances exceed assets`).to.equal(true);
        expect(ltv < liq && ltv <= 7000n, `${ctx}: risk params`).to.equal(true);
      }

      for (let step = 0; step < STEPS; step++) {
        const u = users[Math.floor(r() * users.length)];
        const v = users[Math.floor(r() * users.length)];
        const pick = r();
        let action = "";
        if (pick < 0.14) { action = "supply"; count(action, await ok(m.connect(u).supply(big(r, USDC(300_000)) + 1n))); }
        else if (pick < 0.24) { action = "withdraw"; count(action, await ok(m.connect(u).withdraw(big(r, await m.supplyBalanceOf(u.address)) + 1n))); }
        else if (pick < 0.38) { action = "supplyCollateral"; count(action, await ok(m.connect(u).supplyCollateral(big(r, HYPE(5_000)) + 1n))); }
        else if (pick < 0.46) {
          action = "withdrawCollateral";
          const s = await ok(m.connect(u).withdrawCollateral(big(r, await m.collateral(u.address)) + 1n)); count(action, s);
          if (s) { const d = await m.debtOf(u.address); if (d > 0n) expect(d <= ((await m.collateralValue(u.address)) * (await m.ltvBps())) / 10_000n + 1n, `withdrawCollateral left ${u.address} above LTV`).to.equal(true); }
        }
        else if (pick < 0.60) {
          action = "borrow";
          const room = ((await m.collateralValue(u.address).catch(() => 0n)) * 5500n) / 10_000n;
          const s = await ok(m.connect(u).borrow(big(r, room * 11n / 10n) + 1n)); count(action, s);
          if (s) expect((await m.debtOf(u.address)) <= ((await m.collateralValue(u.address)) * (await m.ltvBps())) / 10_000n + 1n, "borrow left borrower above LTV").to.equal(true);
        }
        else if (pick < 0.70) { action = "repay"; count(action, await ok(m.connect(u).repay(v.address, big(r, (await m.debtOf(v.address)) * 12n / 10n) + 1n))); }
        else if (pick < 0.78) {
          action = "liquidate";
          // Aim at an unhealthy account when one exists, so liquidations are exercised, not just rejected.
          let target = v;
          for (const w of users) if ((await m.debtOf(w.address)) > 0n && !(await m.isHealthy(w.address).catch(() => true))) { target = w; break; }
          const vv = target;
          const healthy = await m.isHealthy(vv.address).catch(() => true);
          const debtBefore = await m.debtOf(vv.address);
          const s = await ok(m.connect(u).liquidate(vv.address, big(r, debtBefore) + 1n)); count(action, s);
          if (s) {
            expect(healthy, "liquidated a healthy account").to.equal(false);
            expect((await m.debtOf(vv.address)) < debtBefore, "liquidation did not reduce debt").to.equal(true);
          }
        }
        else if (pick < 0.88) { action = "price"; px = Math.max(5, px * (0.7 + r() * 0.5)); /* slight downward drift so positions go underwater */ await feed.set(PRICE(px)); }
        else if (pick < 0.94) {
          action = "time";
          await network.provider.send("evm_increaseTime", [Math.floor(r() * 2 * 86400)]); await network.provider.send("evm_mine");
          await feed.set(PRICE(px));
        }
        else if (pick < 0.97) {
          action = "pause+exits";
          await m.connect(guardian).setPaused(true);
          expect(await ok(m.connect(u).supply(USDC(1))), "supply must be blocked while paused").to.equal(false);
          const d = await m.debtOf(v.address);
          if (d > 0n) expect(await ok(m.connect(v).repay(v.address, d)), "repay must work while paused").to.equal(true);
          await m.connect(guardian).setPaused(false);
        }
        else {
          action = "keeper";
          const cur = Number(await m.ltvBps());
          const nl = Math.max(1000, cur - Math.floor(r() * 800));
          await ok(m.connect(keeper).lowerRisk(nl, nl + 800));
          expect(await ok(m.connect(keeper).lowerRisk(cur + 100, cur + 900)), "keeper raised LTV").to.equal(false);
        }
        await check(step, action);
      }
      // Every action type must have actually succeeded sometimes, or the fuzzing proves little.
      campaign.liquidations += stats.liquidate?.[0] ?? 0;
      for (const k of ["supply", "withdraw", "supplyCollateral", "borrow", "repay"]) expect((stats[k]?.[0] ?? 0) > 0, `${k} never succeeded`).to.equal(true);
      console.log(`      seed ${seed}:`, Object.entries(stats).map(([k, [s, f]]) => `${k} ${s}/${s + f}`).join(", "));
    });
  });
}
