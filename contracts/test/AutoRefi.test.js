const { expect } = require("chai");
const { ethers, network } = require("hardhat");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18), P8 = (n) => ethers.parseUnits(String(n), 8);
const DAY = 86400, YEAR = 365 * DAY;
const RAY = (apr) => BigInt(Math.round(apr * 1e9)) * 10n ** 18n;
const PERSEC = (apr) => BigInt(Math.round((apr / YEAR) * 1e18));
const skip = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };
const px = (usd) => (BigInt(Math.round(usd * 1e6)) * 10n ** 36n) / 10n ** 18n;

describe("AmphoraAutoRefi", () => {
  let ar, morpho, irm, oracle, pool, pool2, usdc, hype, keeper, alice, mallory, m;
  beforeEach(async () => {
    [, keeper, alice, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USDC", "USDC", 6); hype = await T.deploy("HYPE", "HYPE", 18);
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    irm = await (await ethers.getContractFactory("MockIrm")).deploy();
    oracle = await (await ethers.getContractFactory("MockOracle")).deploy();
    await oracle.set(px(30));
    const P = await ethers.getContractFactory("MockAavePool");
    pool = await P.deploy(); pool2 = await P.deploy();
    for (const p of [pool, pool2]) { await p.list(hype.target, 18, P8(30), 8000); await p.list(usdc.target, 6, P8(1), 0); await usdc.mint(p.target, U(1_000_000)); }
    m = { loanToken: usdc.target, collateralToken: hype.target, oracle: oracle.target, irm: irm.target, lltv: E("0.77") };
    await morpho.setPrice(m, px(30));
    await usdc.mint(morpho.target, U(1_000_000));
    ar = await (await ethers.getContractFactory("AmphoraAutoRefi")).deploy(morpho.target, keeper.address);
    await ar.allowPool(pool.target, pool.target); await ar.allowPool(pool2.target, pool2.target);
    await hype.mint(alice.address, E(100));
    for (const t of [pool, pool2, morpho]) await hype.connect(alice).approve(t.target, ethers.MaxUint256);
    await ar.connect(alice).configure(50, DAY, true);
  });
  const vDebt = async (p, a) => ethers.getContractAt("PoolToken", (await p.r(a))[1]);
  const aTok = async (p, a) => ethers.getContractAt("PoolToken", (await p.r(a))[0]);
  const pos = async (who) => morpho.position(await morpho.id(m), who);
  const openAave = async (p, borrow = U(1500)) => {
    await p.connect(alice).supply(hype.target, E(100), alice.address, 0);
    await p.connect(alice).borrow(usdc.target, borrow, 2, 0, alice.address);
    await (await aTok(p, hype.target)).connect(alice).approve(ar.target, ethers.MaxUint256);
  };
  const empty = async () => { for (const t of [usdc, hype]) expect(await t.balanceOf(ar.target)).to.equal(0n); };

  it("HyperLend → Morpho when Morpho is cheaper by the borrower's margin", async () => {
    await openAave(pool); await pool.setRate(usdc.target, RAY(0.08)); await irm.set(m, PERSEC(0.03));
    await morpho.connect(alice).setAuthorization(ar.target, true);
    await ar.connect(keeper).aaveToMorpho(alice.address, pool.target, m);
    expect(await (await vDebt(pool, usdc.target)).balanceOf(alice.address)).to.equal(0n);
    expect((await pos(alice.address))[2]).to.equal(E(100));
    await empty();
  });
  it("refuses a move that is not cheaper by the margin", async () => {
    await openAave(pool); await pool.setRate(usdc.target, RAY(0.08)); await irm.set(m, PERSEC(0.078));
    await morpho.connect(alice).setAuthorization(ar.target, true);
    await rv(ar.connect(keeper).aaveToMorpho(alice.address, pool.target, m), "NotCheaper");
  });
  it("refuses a move that would leave the Morpho loan close to its LLTV", async () => {
    await openAave(pool, U(2100)); // 70% LTV; Morpho margin allows 0.9 × 77% = 69.3%
    await pool.setRate(usdc.target, RAY(0.08)); await irm.set(m, PERSEC(0.03));
    await morpho.connect(alice).setAuthorization(ar.target, true);
    await rv(ar.connect(keeper).aaveToMorpho(alice.address, pool.target, m), "Unsafe");
  });
  it("Morpho → HyperLend with credit delegation", async () => {
    await morpho.connect(alice).supplyCollateral(m, E(100), alice.address, "0x");
    await morpho.connect(alice).borrow(m, U(1500), 0, alice.address, alice.address);
    await irm.set(m, PERSEC(0.09)); await pool.setRate(usdc.target, RAY(0.04));
    await morpho.connect(alice).setAuthorization(ar.target, true);
    await (await vDebt(pool, usdc.target)).connect(alice).approveDelegation(ar.target, U(2000));
    await ar.connect(keeper).morphoToAave(alice.address, m, pool.target);
    expect((await pos(alice.address))[1]).to.equal(0n);
    expect(await (await aTok(pool, hype.target)).balanceOf(alice.address)).to.equal(E(100));
    expect((await (await vDebt(pool, usdc.target)).balanceOf(alice.address)) >= U(1500)).to.equal(true);
    await empty();
  });
  it("HyperLend → HypurrFi", async () => {
    await openAave(pool); await pool.setRate(usdc.target, RAY(0.07)); await pool2.setRate(usdc.target, RAY(0.02));
    await (await vDebt(pool2, usdc.target)).connect(alice).approveDelegation(ar.target, U(2000));
    await ar.connect(keeper).aaveToAave(alice.address, pool.target, pool2.target, hype.target, usdc.target);
    expect(await (await aTok(pool2, hype.target)).balanceOf(alice.address)).to.equal(E(100));
    expect(await (await vDebt(pool, usdc.target)).balanceOf(alice.address)).to.equal(0n);
    await empty();
  });
  it("opt-in, cooldown, keeper-only, whitelisted pools", async () => {
    await openAave(pool); await pool.setRate(usdc.target, RAY(0.07)); await pool2.setRate(usdc.target, RAY(0.02));
    await (await vDebt(pool2, usdc.target)).connect(alice).approveDelegation(ar.target, U(4000));
    await rv(ar.connect(mallory).aaveToAave(alice.address, pool.target, pool2.target, hype.target, usdc.target), "NotKeeper");
    await rv(ar.connect(keeper).aaveToAave(mallory.address, pool.target, pool2.target, hype.target, usdc.target), "Off");
    await rv(ar.connect(keeper).aaveToAave(alice.address, pool.target, mallory.address, hype.target, usdc.target), "PoolNotAllowed");
    await ar.connect(keeper).aaveToAave(alice.address, pool.target, pool2.target, hype.target, usdc.target);
    await pool.setRate(usdc.target, RAY(0.01));
    await (await vDebt(pool, usdc.target)).connect(alice).approveDelegation(ar.target, U(4000));
    await (await aTok(pool2, hype.target)).connect(alice).approve(ar.target, ethers.MaxUint256);
    await rv(ar.connect(keeper).aaveToAave(alice.address, pool2.target, pool.target, hype.target, usdc.target), "TooSoon");
    await skip(DAY + 1);
    await ar.connect(keeper).aaveToAave(alice.address, pool2.target, pool.target, hype.target, usdc.target);
  });
  it("config floors and the flash callback guard", async () => {
    await rv(ar.connect(alice).configure(5, DAY, true), "BadConfig");
    await rv(ar.connect(alice).configure(50, 60, true), "BadConfig");
    await rv(ar.onMorphoFlashLoan(1, "0x"), "NotMorpho");
  });
});
