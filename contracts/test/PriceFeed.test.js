const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const MARK = "0x0000000000000000000000000000000000000806";
const ORACLE = "0x0000000000000000000000000000000000000807";

async function installPrecompiles() {
  const M = await ethers.getContractFactory("MockPrecompile");
  const m = await M.deploy();
  const code = await ethers.provider.getCode(m.target);
  for (const a of [MARK, ORACLE]) await network.provider.send("hardhat_setCode", [a, code]);
  return { mark: M.attach(MARK), oracle: M.attach(ORACLE) };
}
async function expectRevert(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error("expected revert"); }

describe("HyperCorePriceFeed", () => {
  let mark, oracle;
  beforeEach(async () => ({ mark, oracle } = await installPrecompiles()));

  it("converts HYPE (szDecimals 2) to raw USDC units x 1e18", async () => {
    await oracle.set(159, 620870); await mark.set(159, 620750); // $62.087 vs $62.075
    const f = await (await ethers.getContractFactory("HyperCorePriceFeed")).deploy(159, 2, 6, 200);
    const [price, at] = await f.latestPrice();
    expect(price).to.equal(62_087_000n * 10n ** 18n); // 62.087 USDC = 62,087,000 raw units
    expect(at).to.equal(BigInt((await ethers.provider.getBlock("latest")).timestamp));
  });

  it("converts BTC (szDecimals 5)", async () => {
    await oracle.set(0, 588640); await mark.set(0, 588350); // $58,864.0
    const f = await (await ethers.getContractFactory("HyperCorePriceFeed")).deploy(0, 5, 6, 200);
    const [price] = await f.latestPrice();
    expect(price).to.equal(58_864_000_000n * 10n ** 18n);
  });

  it("reports stale when oracle and mark disagree beyond the limit, or a price is zero", async () => {
    const f = await (await ethers.getContractFactory("HyperCorePriceFeed")).deploy(159, 2, 6, 200);
    await oracle.set(159, 620000); await mark.set(159, 600000); // 3.2% apart
    expect((await f.latestPrice())[1]).to.equal(0n);
    await oracle.set(159, 0);
    expect((await f.latestPrice())[1]).to.equal(0n);
  });

  it("makes the market pause borrowing when the feed reports stale", async () => {
    const [owner, lender, alice] = await ethers.getSigners();
    await oracle.set(159, 600000); await mark.set(159, 600000); // $60
    const feed = await (await ethers.getContractFactory("HyperCorePriceFeed")).deploy(159, 2, 6, 200);
    const T = await ethers.getContractFactory("MockToken");
    const usdc = await T.deploy("USD Coin", "USDC", 6), hype = await T.deploy("WHYPE", "WHYPE", 18);
    const m = await (await ethers.getContractFactory("AmphoraMarket")).deploy(usdc.target, hype.target, feed.target, 5500, 6300, ethers.parseUnits("1000000", 6), owner.address, owner.address, owner.address);
    await usdc.mint(lender.address, ethers.parseUnits("10000", 6)); await usdc.connect(lender).approve(m.target, ethers.MaxUint256);
    await hype.mint(alice.address, ethers.parseEther("10")); await hype.connect(alice).approve(m.target, ethers.MaxUint256);
    await m.connect(lender).supply(ethers.parseUnits("10000", 6));
    await m.connect(alice).supplyCollateral(ethers.parseEther("10")); // $600
    await m.connect(alice).borrow(ethers.parseUnits("300", 6)); // 50% < 55%
    await expectRevert(m.connect(alice).borrow(ethers.parseUnits("40", 6)), "Unhealthy"); // would be 56.7%
    await mark.set(159, 500000); // oracle/mark gap 20%
    await expectRevert(m.connect(alice).borrow(ethers.parseUnits("1", 6)), "StalePrice");
  });

  it("rejects bad parameters", async () => {
    const F = await ethers.getContractFactory("HyperCorePriceFeed");
    await expectRevert(F.deploy(159, 7, 6, 200), "BadParams");
    await expectRevert(F.deploy(159, 2, 6, 0), "BadParams");
  });
});

describe("LstPriceFeed", () => {
  it("prices kHYPE as HYPE x redemption rate and rejects insane rates", async () => {
    const { mark, oracle } = await installPrecompiles();
    await oracle.set(159, 620000); await mark.set(159, 620000);
    const base = await (await ethers.getContractFactory("HyperCorePriceFeed")).deploy(159, 2, 6, 200);
    const rate = await (await ethers.getContractFactory("MockRate")).deploy();
    await rate.setRate(ethers.parseEther("1.029"));
    const f = await (await ethers.getContractFactory("LstPriceFeed")).deploy(base.target, rate.target, ethers.parseEther("1.5"));
    const [p] = await f.latestPrice();
    expect(p).to.equal((62_000_000n * 10n ** 18n * 1029n) / 1000n);
    await rate.setRate(ethers.parseEther("2"));
    await expectRevert(f.latestPrice(), "BadRate");
  });
});
