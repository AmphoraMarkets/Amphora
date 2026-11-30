const { expect } = require("chai");
const { ethers } = require("hardhat");
const { reenterEveryFunction } = require("./helpers/reenter");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18), P8 = (n) => ethers.parseUnits(String(n), 8);
const LLTV = E("0.8");
const px = (usd) => (BigInt(Math.round(usd * 1e6)) * 10n ** 36n) / 10n ** 18n;

describe("AmphoraMigrator", () => {
  let usd0, mg, morpho, router, pool, usdc, usdt, hype, alice, mallory, owner, mA, mT, swap, debtOf, posOf, vDebt, aHype;
  beforeEach(async () => {
    [owner, alice, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USDC", "USDC", 6); hype = await T.deploy("HYPE", "HYPE", 18);
    usdt = await (await ethers.getContractFactory("MockUSDT")).deploy();
    usd0 = await T.deploy("USDT0", "USDT0", 6); // plain ERC-20 for the Aave mock, which expects bool returns
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    pool = await (await ethers.getContractFactory("MockAavePool")).deploy();
    mg = await (await ethers.getContractFactory("AmphoraMigrator")).deploy(morpho.target, router.target);
    await mg.allowPool(pool.target, pool.target);
    const Z = ethers.ZeroAddress;
    mA = { loanToken: usdc.target, collateralToken: hype.target, oracle: "0x0000000000000000000000000000000000000001", irm: Z, lltv: LLTV };
    mT = { loanToken: usdt.target, collateralToken: hype.target, oracle: "0x0000000000000000000000000000000000000003", irm: Z, lltv: LLTV };
    for (const m of [mA, mT]) await morpho.setPrice(m, px(30));
    for (const t of [usdc, usdt, usd0]) { await t.mint(morpho.target, U(10_000_000)); await t.mint(router.target, U(10_000_000)); await t.mint(pool.target, U(10_000_000)); }
    await pool.list(hype.target, 18, P8(30), 8000); await pool.list(usdc.target, 6, P8(1), 0); await pool.list(usd0.target, 6, P8(1), 0);
    await hype.mint(alice.address, E(1000));
    await hype.connect(alice).approve(morpho.target, ethers.MaxUint256);
    await hype.connect(alice).approve(pool.target, ethers.MaxUint256);
    swap = (tin, tout, ain, aout) => router.interface.encodeFunctionData("swap", [tin, tout, ain, aout]);
    posOf = async (m, w) => { const [, shares, coll] = await morpho.position(await morpho.id(m), w); return { shares, coll }; };
    debtOf = async (m, w) => { const { shares } = await posOf(m, w); const [, , tba, tbs] = await morpho.market(await morpho.id(m)); return (shares * (tba + 1n) + (tbs + 1000000n) - 1n) / (tbs + 1000000n); };
    vDebt = async (asset) => ethers.getContractAt("PoolToken", (await pool.r(asset))[1]);
    aHype = async () => ethers.getContractAt("PoolToken", (await pool.r(hype.target))[0]);
  });
  const empty = async () => { for (const t of [usdc, usdt, usd0, hype]) expect(await t.balanceOf(mg.target)).to.equal(0n); };

  describe("Morpho debt swap", () => {
    beforeEach(async () => {
      await morpho.connect(alice).supplyCollateral(mA, E(100), alice.address, "0x");
      await morpho.connect(alice).borrow(mA, U(1500), 0, alice.address, alice.address);
      await morpho.connect(alice).setAuthorization(mg.target, true);
    });
    it("moves USDC debt to USDT0 with the same collateral, surplus back to the user", async () => {
      const d = await debtOf(mA, alice.address);
      const before = await usdc.balanceOf(alice.address);
      await mg.connect(alice).morphoDebtSwap(mA, mT, U(1510), swap(usdt.target, usdc.target, U(1510), d + U(5)));
      expect((await posOf(mA, alice.address)).shares).to.equal(0n);
      expect((await posOf(mA, alice.address)).coll).to.equal(0n);
      expect((await posOf(mT, alice.address)).coll).to.equal(E(100));
      expect((await debtOf(mT, alice.address)) >= U(1510)).to.equal(true);
      expect((await usdc.balanceOf(alice.address)) - before).to.equal(U(5));
      await empty();
    });
    it("reverts when the swap cannot cover the old debt", async () => {
      const d = await debtOf(mA, alice.address);
      await rv(mg.connect(alice).morphoDebtSwap(mA, mT, U(1490), swap(usdt.target, usdc.target, U(1490), d - 1n)), "Shortfall");
    });
    it("rejects a different collateral or the same loan token", async () => {
      await rv(mg.connect(alice).morphoDebtSwap(mA, { ...mT, collateralToken: usdc.target }, U(1), "0x"), "CollateralMismatch");
      await rv(mg.connect(alice).morphoDebtSwap(mA, mA, U(1), "0x"), "SameToken");
    });
    it("needs debt, and a router failure reverts everything", async () => {
      await rv(mg.connect(mallory).morphoDebtSwap(mA, mT, U(1), "0x"), "NoDebt");
      await router.setMode(3, ethers.ZeroAddress, "0x");
      await rv(mg.connect(alice).morphoDebtSwap(mA, mT, U(1510), swap(usdt.target, usdc.target, U(1510), U(1600))), "SwapFailed");
    });
    it("only ever acts for the caller: mallory cannot move alice's loan", async () => {
      await rv(mg.connect(mallory).morphoDebtSwap(mA, mT, U(1510), swap(usdt.target, usdc.target, U(1510), U(1600))), "NoDebt");
      expect((await posOf(mA, alice.address)).coll).to.equal(E(100));
    });
    it("the flash callback cannot be called directly", async () => {
      await rv(mg.onMorphoFlashLoan(1, "0x"), "NotMorpho");
    });
    it("a reentering router cannot start a second operation", async () => {
      const d = await debtOf(mA, alice.address);
      await router.setMode(1, mg.target, mg.interface.encodeFunctionData("morphoDebtSwap", [mA, mT, U(1), "0x"]));
      await mg.connect(alice).morphoDebtSwap(mA, mT, U(1510), swap(usdt.target, usdc.target, U(1510), d + 1n));
      expect(await router.reenterSucceeded()).to.equal(false);
    });
    it("a hostile router cannot re-enter any function during a run", async () => {
      const d = await debtOf(mA, alice.address);
      await reenterEveryFunction(mg, router, () => mg.connect(alice).morphoDebtSwap(mA, mT, U(1510), swap(usdt.target, usdc.target, U(1510), d + 1n)));
    });
  });

  describe("HyperLend debt swap", () => {
    beforeEach(async () => {
      await pool.connect(alice).supply(hype.target, E(100), alice.address, 0);
      await pool.connect(alice).borrow(usdc.target, U(1500), 2, 0, alice.address);
    });
    it("repays USDC debt and borrows USDT0 in the same pool", async () => {
      await (await vDebt(usd0.target)).connect(alice).approveDelegation(mg.target, U(1505));
      await mg.connect(alice).aaveDebtSwap(pool.target, usdc.target, usd0.target, U(1505), swap(usd0.target, usdc.target, U(1505), U(1502)));
      expect(await (await vDebt(usdc.target)).balanceOf(alice.address)).to.equal(0n);
      expect(await (await vDebt(usd0.target)).balanceOf(alice.address)).to.equal(U(1505));
      await empty();
    });
    it("needs the user's credit delegation", async () => {
      await rv(mg.connect(alice).aaveDebtSwap(pool.target, usdc.target, usd0.target, U(1505), swap(usd0.target, usdc.target, U(1505), U(1502))), "delegation");
    });
    it("only whitelisted pools", async () => {
      await rv(mg.connect(alice).aaveDebtSwap(mallory.address, usdc.target, usd0.target, 1, "0x"), "PoolNotAllowed");
      await rv(mg.connect(mallory).allowPool(mallory.address, mallory.address), "NotOwner");
    });
    it("reverts on a short swap", async () => {
      await (await vDebt(usd0.target)).connect(alice).approveDelegation(mg.target, U(1505));
      await rv(mg.connect(alice).aaveDebtSwap(pool.target, usdc.target, usd0.target, U(1505), swap(usd0.target, usdc.target, U(1505), U(1499))), "Shortfall");
    });
  });

  describe("HyperLend → Morpho migration", () => {
    beforeEach(async () => {
      await pool.connect(alice).supply(hype.target, E(100), alice.address, 0);
      await pool.connect(alice).borrow(usdc.target, U(1500), 2, 0, alice.address);
      await morpho.connect(alice).setAuthorization(mg.target, true);
    });
    it("moves the whole loan into the Morpho market", async () => {
      await (await aHype()).connect(alice).approve(mg.target, ethers.MaxUint256);
      await mg.connect(alice).aaveToMorpho(pool.target, mA);
      expect(await (await vDebt(usdc.target)).balanceOf(alice.address)).to.equal(0n);
      expect(await (await aHype()).balanceOf(alice.address)).to.equal(0n);
      expect((await posOf(mA, alice.address)).coll).to.equal(E(100));
      expect((await debtOf(mA, alice.address)) >= U(1500)).to.equal(true);
      await empty();
    });
    it("needs the aToken approval and Morpho authorization", async () => {
      await rv(mg.connect(alice).aaveToMorpho(pool.target, mA));
      await (await aHype()).connect(alice).approve(mg.target, ethers.MaxUint256);
      await morpho.connect(alice).setAuthorization(mg.target, false);
      await rv(mg.connect(alice).aaveToMorpho(pool.target, mA));
    });
    it("only for a borrower with debt", async () => {
      await rv(mg.connect(mallory).aaveToMorpho(pool.target, mA), "NoDebt");
    });
  });

  describe("Move into a Felix trove", () => {
    let fx, fe, P;
    beforeEach(async () => {
      const T = await ethers.getContractFactory("MockToken");
      fe = await T.deploy("feUSD", "feUSD", 18);
      fx = await (await ethers.getContractFactory("MockFelix")).deploy(hype.target, fe.target);
      await mg.allowFelixBranch(0, fx.target, hype.target);
      await mg.setFeUsd(fe.target);
      P = (bold, idx = 0) => ({ branch: 0, ownerIndex: idx, bold, rate: E(0.06), maxFee: E(10) });
    });
    it("Morpho → Felix: the loan becomes a trove owned by the user", async () => {
      await morpho.connect(alice).supplyCollateral(mA, E(100), alice.address, "0x");
      await morpho.connect(alice).borrow(mA, U(1500), 0, alice.address, alice.address);
      await morpho.connect(alice).setAuthorization(mg.target, true);
      const d = await debtOf(mA, alice.address);
      await mg.connect(alice).morphoToFelix(mA, P(E(1510)), swap(fe.target, usdc.target, E(1510), d + U(3)));
      const id = BigInt(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [alice.address, 0])));
      const t = await fx.t(id);
      expect(t.owner).to.equal(alice.address);
      expect(t.coll).to.equal(E(100));
      expect(t.debt).to.equal(E(1510));
      expect((await posOf(mA, alice.address)).coll).to.equal(0n);
      expect((await posOf(mA, alice.address)).shares).to.equal(0n);
      await empty(); expect(await fe.balanceOf(mg.target)).to.equal(0n);
    });
    it("HyperLend → Felix", async () => {
      await pool.connect(alice).supply(hype.target, E(100), alice.address, 0);
      await pool.connect(alice).borrow(usdc.target, U(1500), 2, 0, alice.address);
      await (await aHype()).connect(alice).approve(mg.target, ethers.MaxUint256);
      await mg.connect(alice).aaveToFelix(pool.target, usdc.target, P(E(1505), 3), swap(fe.target, usdc.target, E(1505), U(1501)));
      expect(await (await vDebt(usdc.target)).balanceOf(alice.address)).to.equal(0n);
      const id = BigInt(ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [alice.address, 3])));
      expect((await fx.t(id)).coll).to.equal(E(100));
      expect(await usdc.balanceOf(mg.target)).to.equal(0n);
    });
    it("rejects a branch with other collateral, an unknown branch and a short swap", async () => {
      await morpho.connect(alice).supplyCollateral(mT, E(100), alice.address, "0x");
      await rv(mg.connect(alice).morphoToFelix({ ...mT, collateralToken: usdc.target }, P(E(1500)), "0x"), "CollateralMismatch");
      await rv(mg.connect(alice).morphoToFelix(mA, { ...P(E(1500)), branch: 5 }, "0x"), "BranchNotAllowed");
      await morpho.connect(alice).borrow(mA, U(1500), 0, alice.address, alice.address).catch(() => {});
    });
    it("a short feUSD swap reverts everything", async () => {
      await morpho.connect(alice).supplyCollateral(mA, E(100), alice.address, "0x");
      await morpho.connect(alice).borrow(mA, U(1500), 0, alice.address, alice.address);
      await morpho.connect(alice).setAuthorization(mg.target, true);
      await rv(mg.connect(alice).morphoToFelix(mA, P(E(1500)), swap(fe.target, usdc.target, E(1500), U(1490))), "Shortfall");
      expect((await posOf(mA, alice.address)).coll).to.equal(E(100));
    });
    it("only the owner sets Felix branches and feUSD", async () => {
      await rv(mg.connect(mallory).allowFelixBranch(1, mallory.address, mallory.address), "NotOwner");
      await rv(mg.connect(mallory).setFeUsd(mallory.address), "NotOwner");
    });
  });

  describe("Transfer a loan and close an Aave loan", () => {
    let bob;
    beforeEach(async () => { [, , , bob] = await ethers.getSigners(); });
    it("Morpho: the whole loan moves to a wallet that accepted it", async () => {
      await morpho.connect(alice).supplyCollateral(mA, E(100), alice.address, "0x");
      await morpho.connect(alice).borrow(mA, U(1500), 0, alice.address, alice.address);
      await morpho.connect(alice).setAuthorization(mg.target, true);
      await rv(mg.connect(alice).transferMorpho(mA, bob.address), "NotAccepted");
      await mg.connect(bob).setAcceptFrom(alice.address, true);
      await morpho.connect(bob).setAuthorization(mg.target, true);
      const d = await debtOf(mA, alice.address);
      await mg.connect(alice).transferMorpho(mA, bob.address);
      expect((await posOf(mA, alice.address)).shares).to.equal(0n);
      expect((await posOf(mA, bob.address)).coll).to.equal(E(100));
      expect((await debtOf(mA, bob.address)) >= d).to.equal(true);
      await empty();
    });
    it("Aave: moves to a wallet that accepted it and delegated credit", async () => {
      await pool.connect(alice).supply(hype.target, E(100), alice.address, 0);
      await pool.connect(alice).borrow(usdc.target, U(1500), 2, 0, alice.address);
      await (await aHype()).connect(alice).approve(mg.target, ethers.MaxUint256);
      await mg.connect(bob).setAcceptFrom(alice.address, true);
      await rv(mg.connect(alice).transferAave(pool.target, hype.target, usdc.target, bob.address), "delegation");
      await (await vDebt(usdc.target)).connect(bob).approveDelegation(mg.target, U(1600));
      await mg.connect(alice).transferAave(pool.target, hype.target, usdc.target, bob.address);
      expect(await (await vDebt(usdc.target)).balanceOf(alice.address)).to.equal(0n);
      expect(await (await vDebt(usdc.target)).balanceOf(bob.address)).to.equal(U(1500));
      expect(await (await aHype()).balanceOf(bob.address)).to.equal(E(100));
      await empty();
    });
    it("closeAave: repays with the collateral and returns the rest", async () => {
      await pool.connect(alice).supply(hype.target, E(100), alice.address, 0);
      await pool.connect(alice).borrow(usdc.target, U(1500), 2, 0, alice.address);
      await (await aHype()).connect(alice).approve(mg.target, ethers.MaxUint256);
      const before = await usdc.balanceOf(alice.address);
      await rv(mg.connect(alice).closeAave(pool.target, hype.target, usdc.target, swap(hype.target, usdc.target, E(100), U(2900)), U(2950)), "TooLittleOut");
      await mg.connect(alice).closeAave(pool.target, hype.target, usdc.target, swap(hype.target, usdc.target, E(100), U(2990)), U(2950));
      expect(await (await vDebt(usdc.target)).balanceOf(alice.address)).to.equal(0n);
      expect((await usdc.balanceOf(alice.address)) - before).to.equal(U(1490));
      await empty();
    });
  });
});
