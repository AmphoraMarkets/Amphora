const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const ORACLE = "0x0000000000000000000000000000000000000807";

async function installOracle() {
  const M = await ethers.getContractFactory("MockPrecompile");
  const m = await M.deploy();
  await network.provider.send("hardhat_setCode", [ORACLE, await ethers.provider.getCode(m.target)]);
  return M.attach(ORACLE);
}
async function expectRevert(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error("expected revert"); }
const deploy = (...a) => ethers.getContractFactory("AmphoraMorphoOracle").then((f) => f.deploy(...a));

describe("AmphoraMorphoOracle", () => {
  let px;
  beforeEach(async () => { px = await installOracle(); });

  it("prices USOL (9 decimals) in USDC wei x 1e36, Morpho's scale", async () => {
    await px.set(5, 1_402_500); // SOL perp, szDecimals 2 -> 4 price decimals: $140.25
    const o = await deploy(5, 2, 9, 6);
    // 1 USOL (1e9 wei) is worth 140.25 USDC (140_250_000 wei): price = 140_250_000 * 1e36 / 1e9
    expect(await o.price()).to.equal((140_250_000n * 10n ** 36n) / 10n ** 9n);
    // What Morpho does with it: collateral value of 2 USOL in USDC wei.
    expect(((2n * 10n ** 9n) * (await o.price())) / 10n ** 36n).to.equal(280_500_000n);
  });

  it("prices an 18-decimal token (HYPE, szDecimals 2) and BTC (8 decimals, szDecimals 5)", async () => {
    await px.set(159, 620_870); // $62.087
    expect(await (await deploy(159, 2, 18, 6)).price()).to.equal((62_087_000n * 10n ** 36n) / 10n ** 18n);
    await px.set(0, 588_640); // $58,864.0
    expect(await (await deploy(0, 5, 8, 6)).price()).to.equal((58_864_000_000n * 10n ** 36n) / 10n ** 8n);
  });

  it("reverts on a zero price and on an unreadable precompile", async () => {
    const o = await deploy(5, 2, 9, 6);
    await px.set(5, 0); // precompile storage outlives setCode, so clear what an earlier test wrote
    await expectRevert(o.price(), "ZeroPrice");
    await network.provider.send("hardhat_setCode", [ORACLE, "0x"]);
    await expectRevert(o.price(), "PrecompileFailed");
  });

  it("rejects impossible decimals", async () => {
    await expectRevert(deploy(5, 7, 9, 6), "BadParams");
    await expectRevert(deploy(5, 2, 50, 6), "BadParams");
  });
});
