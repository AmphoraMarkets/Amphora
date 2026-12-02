const { expect } = require("chai");
const { ethers, network } = require("hardhat");

async function rv(p, name) { try { await p; } catch (e) { if (name) expect(e.message).to.include(name); return; } throw new Error(`expected revert ${name ?? ""}`); }
const U = (n) => ethers.parseUnits(String(n), 6), E = (n) => ethers.parseUnits(String(n), 18);
const DAY = 86400;
const skip = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };
// HYPE at $40: raw 6-dec USD per whole HYPE, scaled 1e18.
const PRICE = 40n * 10n ** 6n * 10n ** 18n;

describe("AmphoraYieldToHype", () => {
  let y2h, usdc, whype, vault, other, router, feed, keeper, alice, mallory, owner;
  const route = (amountIn, amountOut) => router.interface.encodeFunctionData("swap", [usdc.target, whype.target, amountIn, amountOut]);
  beforeEach(async () => {
    [owner, keeper, alice, mallory] = await ethers.getSigners();
    const T = await ethers.getContractFactory("MockToken");
    usdc = await T.deploy("USDC", "USDC", 6);
    whype = await (await ethers.getContractFactory("MockWrapped")).deploy();
    const V = await ethers.getContractFactory("MockVault");
    vault = await V.deploy(usdc.target, "vUSDC"); other = await V.deploy(usdc.target, "vOther");
    router = await (await ethers.getContractFactory("MockRouter")).deploy();
    feed = await (await ethers.getContractFactory("MockFeed")).deploy();
    await feed.set(PRICE);
    y2h = await (await ethers.getContractFactory("AmphoraYieldToHype")).deploy(router.target, feed.target, whype.target, keeper.address, U(25_000));
    await y2h.allowVault(vault.target, true);
    // router holds WHYPE to pay out
    await whype.connect(owner).deposit({ value: E(100) });
    await whype.transfer(router.target, E(100));
    // alice deposits 10k USDC and approves the contract on her shares
    await usdc.mint(alice.address, U(10_000));
    await usdc.connect(alice).approve(vault.target, ethers.MaxUint256);
    await vault.connect(alice).deposit(U(10_000), alice.address);
    await vault.connect(alice).approve(y2h.target, ethers.MaxUint256);
  });
  const accrue = async (amt) => { await usdc.mint(vault.target, amt); }; // vault earns interest

  it("takes only the interest and pays it out as native HYPE", async () => {
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(5), DAY);
    await accrue(U(100)); // +100 USDC across the vault (alice is the only holder)
    await skip(DAY + 1);
    const y = await y2h.harvestable(alice.address);
    expect(y >= U(100) - 2n && y <= U(100)).to.equal(true);
    const before = await ethers.provider.getBalance(alice.address);
    await y2h.connect(keeper).harvest(alice.address, route(y, E(2.49)), 0);
    expect(await ethers.provider.getBalance(alice.address) - before).to.equal(E(2.49));
    // principal untouched
    const left = await y2h.getFunction("valueOf")(alice.address, vault.target); expect(left >= U(10_000) - 2n && left <= U(10_000) + 2n).to.equal(true);
    expect(await usdc.balanceOf(y2h.target)).to.equal(0n);
    expect(await whype.balanceOf(y2h.target)).to.equal(0n);
  });

  it("a baseline below the position's value is raised to it (no principal on day one)", async () => {
    await y2h.connect(alice).setPlan(vault.target, U(9_000), U(5), DAY);
    expect((await y2h.plans(alice.address)).baseline).to.equal(U(10_000));
    await y2h.connect(alice).setPlan(vault.target, 0, U(5), DAY);
    expect((await y2h.plans(alice.address)).baseline).to.equal(U(10_000));
    expect(await y2h.harvestable(alice.address)).to.equal(0n);
  });

  it("refuses a swap paying under the oracle floor, even with keeper minOut = 0", async () => {
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(5), DAY);
    await accrue(U(100)); await skip(DAY + 1);
    const y = await y2h.harvestable(alice.address);
    // 100 USDC at $40 = 2.5 HYPE; floor at 1.5% slippage = 2.4625
    await rv(y2h.connect(keeper).harvest(alice.address, route(y, E(2.4)), 0), "TooLittleOut");
  });

  it("refuses a route that pays the HYPE to someone else", async () => {
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(5), DAY);
    await accrue(U(100)); await skip(DAY + 1);
    await router.setMode(4, mallory.address, "0x");
    await rv(y2h.connect(keeper).harvest(alice.address, route(await y2h.harvestable(alice.address), E(2.49)), 0), "TooLittleOut");
  });

  it("stale or broken oracle stops harvests", async () => {
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(5), DAY);
    await accrue(U(100)); await skip(DAY + 1);
    await feed.setAt(PRICE, 0);
    await rv(y2h.connect(keeper).harvest(alice.address, route(await y2h.harvestable(alice.address), E(2.49)), 0), "StalePrice");
  });

  it("keeper only, once per period, above the minimum, only with a plan", async () => {
    await rv(y2h.connect(keeper).harvest(alice.address, "0x", 0), "NoPlan");
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(50), DAY);
    await accrue(U(100));
    await rv(y2h.connect(keeper).harvest(alice.address, "0x", 0), "TooSoon");
    await skip(DAY + 1);
    await rv(y2h.connect(mallory).harvest(alice.address, "0x", 0), "NotKeeper");
    await y2h.connect(keeper).harvest(alice.address, route(await y2h.harvestable(alice.address), E(2.49)), 0);
    await accrue(U(10)); await skip(DAY + 1);
    await rv(y2h.connect(keeper).harvest(alice.address, "0x", 0), "NothingToHarvest");
  });

  it("only listed vaults; delisting stops harvests", async () => {
    await rv(y2h.connect(alice).setPlan(other.target, U(10_000), U(5), DAY), "VaultNotAllowed");
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(5), DAY);
    await y2h.allowVault(vault.target, false);
    await accrue(U(100)); await skip(DAY + 1);
    await rv(y2h.connect(keeper).harvest(alice.address, "0x", 0), "VaultNotAllowed");
  });

  it("enforces the launch cap and frees room on cancel", async () => {
    await y2h.setCap(U(10_000));
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(5), DAY);
    await usdc.mint(mallory.address, U(1)); await usdc.connect(mallory).approve(vault.target, ethers.MaxUint256);
    await vault.connect(mallory).deposit(U(1), mallory.address);
    await rv(y2h.connect(mallory).setPlan(vault.target, U(1), 0, DAY), "OverCap");
    await y2h.connect(alice).cancel();
    expect(await y2h.totalBaseline()).to.equal(0n);
    await y2h.connect(mallory).setPlan(vault.target, U(1), 0, DAY);
  });

  it("delivers WHYPE when the wallet refuses native HYPE", async () => {
    const nn = await (await ethers.getContractFactory("NoNative")).deploy();
    await usdc.mint(nn.target, U(1_000));
    await nn.exec(usdc.target, usdc.interface.encodeFunctionData("approve", [vault.target, ethers.MaxUint256]));
    await nn.exec(vault.target, vault.interface.encodeFunctionData("deposit", [U(1_000), nn.target]));
    await nn.exec(vault.target, vault.interface.encodeFunctionData("approve", [y2h.target, ethers.MaxUint256]));
    const v = await y2h.getFunction("valueOf")(nn.target, vault.target);
    await nn.exec(y2h.target, y2h.interface.encodeFunctionData("setPlan", [vault.target, v, 0, DAY]));
    await accrue(U(110)); await skip(DAY + 1);
    const y = await y2h.harvestable(nn.target);
    const out = (y * 10n ** 36n / PRICE);
    await y2h.connect(keeper).harvest(nn.target, route(y, out), 0);
    expect(await whype.balanceOf(nn.target)).to.equal(out);
  });

  it("owner controls are owner-only and ownership moves in two steps", async () => {
    await rv(y2h.connect(mallory).setCap(1), "NotOwner");
    await rv(y2h.connect(mallory).allowVault(other.target, true), "NotOwner");
    await y2h.transferOwnership(alice.address);
    expect(await y2h.owner()).to.equal(owner.address);
    await y2h.connect(alice).acceptOwnership();
    expect(await y2h.owner()).to.equal(alice.address);
  });

  it("a re-entrant router cannot call back in", async () => {
    await y2h.connect(alice).setPlan(vault.target, U(10_000), U(5), DAY);
    await accrue(U(100)); await skip(DAY + 1);
    await router.setMode(1, y2h.target, y2h.interface.encodeFunctionData("cancel", []));
    await y2h.connect(keeper).harvest(alice.address, route(await y2h.harvestable(alice.address), E(2.49)), 0);
    expect(await router.reenterSucceeded()).to.equal(false);
  });
});
