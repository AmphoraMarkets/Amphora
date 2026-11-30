const { expect } = require("chai");
const { ethers, network } = require("hardhat");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18), P8 = (n) => ethers.parseUnits(String(n), 8);
const DAY = 86400;
const skip = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };

describe("AmphoraAutoYield", () => {
  let ay, usdc, other, vA, vB, vX, morpho, pool, hype, keeper, alice, mallory, mkt;
  beforeEach(async () => {
    [, keeper, alice, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USDC", "USDC", 6); other = await T.deploy("USDT", "USDT", 6); hype = await T.deploy("HYPE", "HYPE", 18);
    const V = await ethers.getContractFactory("MockVault");
    vA = await V.deploy(usdc.target, "vA"); vB = await V.deploy(usdc.target, "vB"); vX = await V.deploy(other.target, "vX");
    morpho = await (await ethers.getContractFactory("MockMorpho")).deploy();
    pool = await (await ethers.getContractFactory("MockAavePool")).deploy();
    ay = await (await ethers.getContractFactory("AmphoraAutoYield")).deploy(morpho.target, keeper.address);
    await ay.allowPool(pool.target, true);
    await usdc.mint(alice.address, U(10_000));
    await usdc.connect(alice).approve(vA.target, ethers.MaxUint256);
    await vA.connect(alice).deposit(U(10_000), alice.address);
    for (const v of [vA, vB, vX]) await v.connect(alice).approve(ay.target, ethers.MaxUint256);
    mkt = { loanToken: usdc.target, collateralToken: hype.target, oracle: "0x0000000000000000000000000000000000000001", irm: ethers.ZeroAddress, lltv: E("0.8") };
    await morpho.setPrice(mkt, (30n * 10n ** 6n * 10n ** 36n) / 10n ** 18n);
    await usdc.mint(morpho.target, U(1_000_000));
  });

  describe("auto-yield", () => {
    beforeEach(async () => { await ay.connect(alice).setVaults([vA.target, vB.target], true, DAY); });
    it("moves the whole position to another listed vault", async () => {
      await ay.connect(keeper).rebalance(alice.address, vA.target, vB.target, 0);
      expect(await vA.balanceOf(alice.address)).to.equal(0n);
      expect(await vB.convertToAssets(await vB.balanceOf(alice.address))).to.equal(U(10_000));
      expect(await usdc.balanceOf(ay.target)).to.equal(0n);
    });
    it("once per cooldown", async () => {
      await ay.connect(keeper).rebalance(alice.address, vA.target, vB.target, 0);
      await rv(ay.connect(keeper).rebalance(alice.address, vB.target, vA.target, 0), "TooSoon");
      await skip(DAY + 1);
      await ay.connect(keeper).rebalance(alice.address, vB.target, vA.target, 0);
    });
    it("only listed vaults, same asset, keeper only", async () => {
      await rv(ay.connect(keeper).rebalance(alice.address, vA.target, mallory.address, 0), "VaultNotAllowed");
      await ay.connect(alice).setVaults([vX.target], true, DAY);
      await rv(ay.connect(keeper).rebalance(alice.address, vA.target, vX.target, 0), "AssetMismatch");
      await rv(ay.connect(mallory).rebalance(alice.address, vA.target, vB.target, 0), "NotKeeper");
    });
    it("a vault that would lose value on entry is refused", async () => {
      // Someone donates to vB so its share price jumps, then the vault's virtual-share rounding loses dust; a real
      // loss comes from a malicious vault: simulate with a vault whose asset() matches but deposits nothing back.
      const Bad = await ethers.getContractFactory("MockVault");
      const vBad = await Bad.deploy(usdc.target, "bad");
      await usdc.mint(mallory.address, U(2_000_000)); await usdc.connect(mallory).approve(vBad.target, ethers.MaxUint256);
      await vBad.connect(mallory).deposit(1, mallory.address);
      await usdc.connect(mallory).transfer(vBad.target, U(1_000_000)); // inflation: a 10k deposit mints 0 shares
      await ay.connect(alice).setVaults([vBad.target], true, DAY);
      await rv(ay.connect(keeper).rebalance(alice.address, vA.target, vBad.target, 0), "MoveLoss");
    });
    it("cooldown has a floor", async () => { await rv(ay.connect(alice).setVaults([vA.target], true, 60), "BadConfig"); });
  });

  describe("auto-repay", () => {
    beforeEach(async () => {
      await hype.mint(alice.address, E(100)); await hype.connect(alice).approve(morpho.target, ethers.MaxUint256);
      await morpho.connect(alice).supplyCollateral(mkt, E(100), alice.address, "0x");
      await morpho.connect(alice).borrow(mkt, U(1000), 0, alice.address, alice.address);
      await ay.connect(alice).setRepayMorpho(vA.target, mkt, U(10_000), U(10), DAY);
    });
    const debt = async () => { const id = await morpho.id(mkt); const [, sh] = await morpho.position(id, alice.address); const [, , ta, ts] = await morpho.market(id); return (sh * (ta + 1n)) / (ts + 1000000n); };
    it("repays the loan with only the yield", async () => {
      await usdc.mint(vA.target, U(300)); // the vault earns 3%
      const y = await ay.harvestable(alice.address);
      expect(y > U(299)).to.equal(true);
      await skip(DAY + 1);
      await ay.connect(keeper).harvestToRepay(alice.address);
      expect((await debt()) <= U(1000) - U(299)).to.equal(true);
      expect((await vA.convertToAssets(await vA.balanceOf(alice.address))) >= U(9_999)).to.equal(true); // principal untouched
      expect(await usdc.balanceOf(ay.target)).to.equal(0n);
    });
    it("yield above the debt closes it and the rest goes back", async () => {
      await usdc.mint(vA.target, U(1500));
      await skip(DAY + 1);
      const before = await usdc.balanceOf(alice.address);
      await ay.connect(keeper).harvestToRepay(alice.address);
      expect(await debt()).to.equal(0n);
      expect((await usdc.balanceOf(alice.address)) - before > U(400)).to.equal(true);
    });
    it("nothing to take below the baseline or the minimum, not too often", async () => {
      await skip(DAY + 1);
      await rv(ay.connect(keeper).harvestToRepay(alice.address), "NothingToHarvest");
      await usdc.mint(vA.target, U(300));
      await ay.connect(keeper).harvestToRepay(alice.address);
      await usdc.mint(vA.target, U(300));
      await rv(ay.connect(keeper).harvestToRepay(alice.address), "TooSoon");
    });
    it("only the keeper; config must match the loan asset", async () => {
      await rv(ay.connect(mallory).harvestToRepay(alice.address), "NotKeeper");
      await rv(ay.connect(alice).setRepayMorpho(vX.target, mkt, 0, 0, DAY), "BadConfig");
      await rv(ay.connect(alice).setRepayAave(vA.target, mallory.address, 0, 0, DAY), "BadConfig");
    });
    it("repays a HyperLend-style loan too", async () => {
      await pool.list(hype.target, 18, P8(30), 8000); await pool.list(usdc.target, 6, P8(1), 0);
      await usdc.mint(pool.target, U(100_000));
      await hype.mint(alice.address, E(100)); await hype.connect(alice).approve(pool.target, ethers.MaxUint256);
      await pool.connect(alice).supply(hype.target, E(100), alice.address, 0);
      await pool.connect(alice).borrow(usdc.target, U(500), 2, 0, alice.address);
      await ay.connect(alice).setRepayAave(vA.target, pool.target, U(10_000), U(10), DAY);
      await usdc.mint(vA.target, U(200));
      await skip(DAY + 1);
      await ay.connect(keeper).harvestToRepay(alice.address);
      const vd = await ethers.getContractAt("PoolToken", (await pool.r(usdc.target))[1]);
      expect((await vd.balanceOf(alice.address)) <= U(301)).to.equal(true);
    });
  });
});
