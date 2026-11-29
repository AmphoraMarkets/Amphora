const { expect } = require("chai");
const { ethers, network } = require("hardhat");

/**
 * AmphoraMorphoSwap: unit tests, attack scenarios and a randomized (fuzz) campaign against a Morpho stand-in.
 * Invariants checked after every operation:
 *  - the helper holds no token balance and no allowance to the router;
 *  - the flash loan is always repaid (Morpho's loan-token balance moves only by real borrows and repays);
 *  - only the caller's own position changes;
 *  - every position the helper leaves behind passes the LLTV check.
 */
const U = (n) => ethers.parseUnits(String(n), 6);
const E = (n) => ethers.parseUnits(String(n), 18);
const LLTV = E("0.8");
// Morpho oracle price: loan units per collateral unit, scaled 1e36. USDC (6) per HYPE (18) at $p.
const px = (usd) => (BigInt(Math.round(usd * 1e6)) * 10n ** 36n) / 10n ** 18n;
async function rv(p, name) {
  try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; }
  throw new Error(`expected revert ${name ?? ""}`);
}
const near = (a, b, tol) => { const d = a > b ? a - b : b - a; expect(d <= tol, `${a} not within ${tol} of ${b}`).to.equal(true); };
const FUZZ_RUNS = Number(process.env.FUZZ_RUNS ?? 60);

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function setup() {
  const [deployer, alice, bob, mallory] = await ethers.getSigners();
  const T = await ethers.getContractFactory("MockToken");
  const usdc = await T.deploy("USD Coin", "USDC", 6);
  const hype = await T.deploy("HYPE", "HYPE", 18);
  const khype = await T.deploy("kHYPE", "kHYPE", 18);
  const usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
  const morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
  const router = await (await ethers.getContractFactory("MockRouter")).deploy();
  const helper = await (await ethers.getContractFactory("AmphoraMorphoSwap")).deploy(await morpho.getAddress(), await router.getAddress());
  const Z = ethers.ZeroAddress;
  const mk = async (loan, coll, oracle) => ({ loanToken: await loan.getAddress(), collateralToken: await coll.getAddress(), oracle, irm: Z, lltv: LLTV });
  const mA = await mk(usdc, hype, "0x0000000000000000000000000000000000000001");
  const mB = await mk(usdc, khype, "0x0000000000000000000000000000000000000002");
  const mT = await mk(usdt, hype, "0x0000000000000000000000000000000000000003");
  for (const m of [mA, mB, mT]) await morpho.setPrice(m, px(30));
  // Liquidity in Morpho and inventory in the router.
  await usdc.mint(await morpho.getAddress(), U(10_000_000));
  await usdt.mint(await morpho.getAddress(), U(10_000_000));
  for (const t of [usdc, hype, khype, usdt]) await t.mint(await router.getAddress(), t === usdc || t === usdt ? U(10_000_000) : E(1_000_000));
  for (const s of [alice, bob, mallory]) {
    await hype.mint(s.address, E(10_000)); await khype.mint(s.address, E(10_000));
    for (const t of [hype, khype]) {
      await t.connect(s).approve(await morpho.getAddress(), ethers.MaxUint256);
      await t.connect(s).approve(await helper.getAddress(), ethers.MaxUint256);
    }
  }
  const swapData = (tin, tout, ain, aout) => router.interface.encodeFunctionData("swap", [tin, tout, ain, aout]);
  const open = async (s, m, coll, debt) => {
    await morpho.connect(s).supplyCollateral(m, coll, s.address, "0x");
    if (debt > 0n) await morpho.connect(s).borrow(m, debt, 0, s.address, s.address);
  };
  const posOf = async (m, who) => { const [, shares, coll] = await morpho.position(await morpho.id(m), who); return { shares, coll }; };
  const debtOf = async (m, who) => {
    const { shares } = await posOf(m, who);
    const [, , tba, tbs] = await morpho.market(await morpho.id(m));
    return (shares * (tba + 1n) + (tbs + 1000000n) - 1n) / (tbs + 1000000n);
  };
  const healthy = async (m, who) => {
    const { coll } = await posOf(m, who);
    const max = ((coll * (await morpho.price(await morpho.id(m)))) / 10n ** 36n) * LLTV / E(1);
    return (await debtOf(m, who)) <= max;
  };
  const empty = async () => {
    const h = await helper.getAddress(), r = await router.getAddress();
    for (const t of [usdc, hype, khype, usdt]) {
      expect(await t.balanceOf(h), "helper balance").to.equal(0n);
      expect(await t.allowance(h, r), "router allowance").to.equal(0n);
    }
  };
  return { deployer, alice, bob, mallory, usdc, hype, khype, usdt, morpho, router, helper, mA, mB, mT, swapData, open, posOf, debtOf, healthy, empty };
}

describe("AmphoraMorphoSwap", function () {
  this.timeout(600_000);
  let c;
  beforeEach(async () => { c = await setup(); });

  it("rejects zero addresses in the constructor", async () => {
    const F = await ethers.getContractFactory("AmphoraMorphoSwap");
    await rv(F.deploy(ethers.ZeroAddress, c.deployer.address), "zero address");
    await rv(F.deploy(c.deployer.address, ethers.ZeroAddress), "zero address");
  });

  describe("happy paths", () => {
    it("swapCollateral moves the whole position and leaves nothing behind", async () => {
      const { alice, morpho, helper, mA, mB, hype, khype } = c;
      await c.open(alice, mA, E(100), U(1500));
      const debt = await c.debtOf(mA, alice.address);
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await helper.connect(alice).swapCollateral(mA, mB, c.swapData(await hype.getAddress(), await khype.getAddress(), E(100), E(98)), E(97));
      expect((await c.posOf(mA, alice.address)).shares).to.equal(0n);
      expect((await c.posOf(mA, alice.address)).coll).to.equal(0n);
      expect((await c.posOf(mB, alice.address)).coll).to.equal(E(98));
      near(await c.debtOf(mB, alice.address), debt, 1n);
      await c.empty();
    });

    it("leverage adds collateral and debt in one go", async () => {
      const { alice, morpho, helper, mA, usdc, hype } = c;
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await helper.connect(alice).leverage(mA, E(10), U(150), c.swapData(await usdc.getAddress(), await hype.getAddress(), U(150), E(5)), E(4.9));
      expect((await c.posOf(mA, alice.address)).coll).to.equal(E(15));
      near(await c.debtOf(mA, alice.address), U(150), 1n);
      expect(await c.healthy(mA, alice.address)).to.equal(true);
      await c.empty();
    });

    it("close repays everything and returns the rest in the loan token", async () => {
      const { alice, morpho, helper, mA, usdc, hype } = c;
      await c.open(alice, mA, E(10), U(100));
      const before = await usdc.balanceOf(alice.address);
      const debt = await c.debtOf(mA, alice.address);
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await helper.connect(alice).close(mA, c.swapData(await hype.getAddress(), await usdc.getAddress(), E(10), U(299)), U(290));
      const p = await c.posOf(mA, alice.address);
      expect(p.shares).to.equal(0n); expect(p.coll).to.equal(0n);
      expect((await usdc.balanceOf(alice.address)) - before).to.equal(U(299) - debt);
      await c.empty();
    });

    it("works with a USDT-style loan token (no return values, zero-first approvals)", async () => {
      const { alice, morpho, helper, mT, usdt, hype } = c;
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await helper.connect(alice).leverage(mT, E(10), U(100), c.swapData(await usdt.getAddress(), await hype.getAddress(), U(100), E(3)), 0);
      // Second leverage: the helper's allowance to Morpho is non-zero from the first flash repay pull? it must still work.
      await helper.connect(alice).leverage(mT, 0, U(50), c.swapData(await usdt.getAddress(), await hype.getAddress(), U(50), E(1.5)), 0);
      await helper.connect(alice).close(mT, c.swapData(await hype.getAddress(), await usdt.getAddress(), E(14.5), U(430)), 0);
      expect((await c.posOf(mT, alice.address)).shares).to.equal(0n);
      await c.empty();
    });
  });

  describe("attack scenarios", () => {
    it("the flash-loan callback cannot be called by anyone but Morpho", async () => {
      await rv(c.helper.connect(c.mallory).onMorphoFlashLoan(1, "0x"), "NotMorpho");
    });

    it("Morpho calling the callback outside an operation is refused", async () => {
      const m = await c.morpho.getAddress();
      await network.provider.request({ method: "hardhat_impersonateAccount", params: [m] });
      await network.provider.send("hardhat_setBalance", [m, "0xDE0B6B3A7640000"]);
      const s = await ethers.getSigner(m);
      await rv(c.helper.connect(s).onMorphoFlashLoan(1, ethers.AbiCoder.defaultAbiCoder().encode(["uint256"], [1])), "NotActive");
      await network.provider.request({ method: "hardhat_stopImpersonatingAccount", params: [m] });
    });

    it("an attacker cannot touch a victim's position even while the victim has authorized the helper", async () => {
      const { alice, mallory, morpho, helper, mA, mB, usdc, hype, khype } = c;
      await c.open(alice, mA, E(100), U(1000));
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      const snap = await c.posOf(mA, alice.address);
      await rv(helper.connect(mallory).close(mA, c.swapData(await hype.getAddress(), await usdc.getAddress(), E(100), U(3000)), 0), "NoDebt");
      await rv(helper.connect(mallory).swapCollateral(mA, mB, c.swapData(await hype.getAddress(), await khype.getAddress(), E(100), E(100)), 0), "NoDebt");
      // Leverage always borrows on behalf of msg.sender: the attacker has no collateral and no authorization of its own.
      await rv(helper.connect(mallory).leverage(mA, 0, U(1000), c.swapData(await usdc.getAddress(), await hype.getAddress(), U(1000), E(1)), 0));
      const after = await c.posOf(mA, alice.address);
      expect(after.shares).to.equal(snap.shares); expect(after.coll).to.equal(snap.coll);
    });

    it("a hostile router re-entering the helper is blocked by the lock", async () => {
      const { alice, morpho, helper, router, mA, mB, usdc, hype, khype } = c;
      await c.open(alice, mA, E(100), U(1000));
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      for (const inner of [
        helper.interface.encodeFunctionData("close", [mA, "0x", 0]),
        helper.interface.encodeFunctionData("leverage", [mA, 0, U(1), "0x", 0]),
        helper.interface.encodeFunctionData("swapCollateral", [mA, mB, "0x", 0]),
      ]) {
        await router.setMode(1, await helper.getAddress(), inner);
        await helper.connect(alice).leverage(mA, 0, U(10), c.swapData(await usdc.getAddress(), await hype.getAddress(), U(10), E(0.4)), 0);
        expect(await router.reentered()).to.equal(true);
        expect(await router.reenterSucceeded()).to.equal(false);
      }
      await c.empty();
    });

    it("a router pulling more than the swap amount fails instead of draining", async () => {
      const { alice, morpho, helper, router, mA, usdc, hype } = c;
      await c.open(alice, mA, E(10), U(100));
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await router.setMode(2, ethers.ZeroAddress, "0x");
      await rv(helper.connect(alice).close(mA, c.swapData(await hype.getAddress(), await usdc.getAddress(), E(10), U(299)), 0), "SwapFailed");
      expect((await c.posOf(mA, alice.address)).coll).to.equal(E(10));
    });

    it("a failing swap reverts the whole operation", async () => {
      const { alice, morpho, helper, router, mA, usdc, hype } = c;
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await router.setMode(3, ethers.ZeroAddress, "0x");
      await rv(helper.connect(alice).leverage(mA, E(1), U(10), c.swapData(await usdc.getAddress(), await hype.getAddress(), U(10), E(0.3)), 0), "SwapFailed");
      expect(await c.hype.balanceOf(alice.address)).to.equal(E(10_000));
    });

    it("slippage guards hold on every entry point", async () => {
      const { alice, morpho, helper, mA, mB, usdc, hype, khype } = c;
      await c.open(alice, mA, E(10), U(100));
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await rv(helper.connect(alice).swapCollateral(mA, mB, c.swapData(await hype.getAddress(), await khype.getAddress(), E(10), E(9)), E(9.5)), "TooLittleOut");
      await rv(helper.connect(alice).leverage(mA, E(5), U(30), c.swapData(await usdc.getAddress(), await hype.getAddress(), U(30), E(0.5)), E(1)), "TooLittleOut");
      await rv(helper.connect(alice).close(mA, c.swapData(await hype.getAddress(), await usdc.getAddress(), E(10), U(200)), U(250)), "TooLittleOut");
    });

    it("a close whose swap does not cover the debt reverts (flash loan not repaid)", async () => {
      const { alice, morpho, helper, mA, usdc, hype } = c;
      await c.open(alice, mA, E(10), U(200));
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await rv(helper.connect(alice).close(mA, c.swapData(await hype.getAddress(), await usdc.getAddress(), E(10), U(150)), 0));
      expect((await c.posOf(mA, alice.address)).coll).to.equal(E(10));
    });

    it("an unsafe destination position is refused by Morpho's own health check", async () => {
      const { alice, morpho, helper, mA, mB, hype, khype } = c;
      await c.open(alice, mA, E(100), U(2000));
      await morpho.setPrice(mB, px(20)); // new collateral worth less: 100 kHYPE * $20 * 0.8 = $1600 < $2000 debt
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      await rv(helper.connect(alice).swapCollateral(mA, mB, c.swapData(await hype.getAddress(), await khype.getAddress(), E(100), E(100)), 0), "insufficient collateral");
    });

    it("operations without the Morpho authorization fail cleanly", async () => {
      const { alice, helper, mA, usdc, hype } = c;
      await c.open(alice, mA, E(10), U(100));
      await rv(helper.connect(alice).close(mA, c.swapData(await hype.getAddress(), await usdc.getAddress(), E(10), U(299)), 0), "unauthorized");
    });

    it("tokens donated to the helper are swept to the next caller, never stuck", async () => {
      const { alice, mallory, morpho, helper, mA, usdc, hype } = c;
      await usdc.mint(mallory.address, U(5));
      await usdc.connect(mallory).transfer(await helper.getAddress(), U(5));
      await morpho.connect(alice).setAuthorization(await helper.getAddress(), true);
      const before = await usdc.balanceOf(alice.address);
      await helper.connect(alice).leverage(mA, E(1), U(10), c.swapData(await usdc.getAddress(), await hype.getAddress(), U(10), E(0.3)), 0);
      expect((await usdc.balanceOf(alice.address)) - before).to.equal(U(5));
      await c.empty();
    });

    it("rejects mismatched markets", async () => {
      const { alice, helper, mA, mT } = c;
      await rv(helper.connect(alice).swapCollateral(mA, mT, "0x", 0), "LoanTokenMismatch");
      await rv(helper.connect(alice).swapCollateral(mA, mA, "0x", 0), "SameCollateral");
    });
  });

  describe(`fuzz · ${FUZZ_RUNS} random runs`, () => {
    it("keeps every invariant across random sizes, prices, interest and operations", async () => {
      const r = rng(Number(process.env.FUZZ_SEED ?? 7));
      const { alice, bob, morpho, helper, mA, mB, usdc, hype, khype } = c;
      const users = [alice, bob];
      for (const u of users) await morpho.connect(u).setAuthorization(await helper.getAddress(), true);
      const H = await hype.getAddress(), K = await khype.getAddress(), D = await usdc.getAddress();
      let done = 0, reverted = 0;
      for (let i = 0; i < FUZZ_RUNS; i++) {
        const u = users[Math.floor(r() * users.length)];
        const other = users.find((x) => x !== u);
        const otherA = await c.posOf(mA, other.address), otherB = await c.posOf(mB, other.address);
        await morpho.setInterestBps(BigInt(Math.floor(r() * 50)));
        const price = 10 + r() * 50;
        await morpho.setPrice(mA, px(price)); await morpho.setPrice(mB, px(price * (0.9 + r() * 0.2)));
        const kind = Math.floor(r() * 3);
        const morphoUsdcBefore = await usdc.balanceOf(await morpho.getAddress());
        let ok = true;
        try {
          if (kind === 0) {
            const add = E((r() * 20).toFixed(6));
            const borrowUsd = r() * 400 + 1;
            const out = E(((borrowUsd / price) * (0.95 + r() * 0.08)).toFixed(6));
            await helper.connect(u).leverage(mA, add, U(borrowUsd.toFixed(6)), c.swapData(D, H, U(borrowUsd.toFixed(6)), out), 0);
          } else if (kind === 1) {
            const { coll } = await c.posOf(mA, u.address);
            const out = (coll * BigInt(Math.floor((0.9 + r() * 0.15) * 1e6))) / 1000000n;
            await helper.connect(u).swapCollateral(mA, mB, c.swapData(H, K, coll, out), 0);
          } else {
            const { coll } = await c.posOf(mA, u.address);
            const usd = (coll * BigInt(Math.round(price * 1e6))) / E(1);
            await helper.connect(u).close(mA, c.swapData(H, D, coll, (usd * BigInt(Math.floor((0.9 + r() * 0.1) * 1e6))) / 1000000n), 0);
          }
        } catch { ok = false; }
        ok ? done++ : reverted++;
        await c.empty();
        // Only the caller's position may change.
        const a2 = await c.posOf(mA, other.address), b2 = await c.posOf(mB, other.address);
        expect(a2.shares).to.equal(otherA.shares); expect(a2.coll).to.equal(otherA.coll);
        expect(b2.shares).to.equal(otherB.shares); expect(b2.coll).to.equal(otherB.coll);
        // Positions the helper touched are healthy at the price used for the operation (Morpho checked them).
        if (ok) for (const m of kind === 1 ? [mA, mB] : [mA]) expect(await c.healthy(m, u.address), `unhealthy after op ${kind}`).to.equal(true);
        // Flash loans net out: Morpho's cash moves only by new debt (leverage) or repaid debt (close/swap net 0).
        const delta = (await usdc.balanceOf(await morpho.getAddress())) - morphoUsdcBefore;
        if (!ok) expect(delta).to.equal(0n);
        if (ok && kind === 0) expect(delta < 0n).to.equal(true);
        if (ok && kind === 1) expect(delta).to.equal(0n);
        if (ok && kind === 2) expect(delta >= 0n).to.equal(true);
      }
      expect(done, "too few successful runs").to.be.greaterThan(FUZZ_RUNS / 4);
      console.log(`      fuzz: ${done} ok, ${reverted} reverted (expected for unsafe random inputs)`);
    });
  });
});
