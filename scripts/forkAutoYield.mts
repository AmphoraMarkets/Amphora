/**
 * Fork test for AmphoraAutoYield on real Morpho vaults: a lender deposits USDC into the lower-paying of two USDC vaults,
 * lists both, and the keeper moves the deposit to the better one; then a repay plan uses the deposit's yield (here:
 * a baseline set 5 USDC below its value) to pay down the lender's own Morpho WHYPE/USDC loan.
 * Run: npx tsx scripts/forkAutoYield.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, keccak256, encodeAbiParameters, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { MORPHO, autoYieldAbi, morphoAbi } from "../lib/morpho";
import { morphoVaults } from "../lib/morphoApi";
import { runAutoYield } from "../lib/autoYield";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const dep = privateKeyToAccount(KEY);
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address, WHYPE = "0x5555555555555555555555555555555555555555" as Address;
const M = { loanToken: USDC, collateralToken: WHYPE, oracle: "0x194FFF37872BAC3531a41fA5C426090ff84f4f31" as Address, irm: "0xD4a426F010986dCad727e8dd6eed44cA4A9b7483" as Address, lltv: 770000000000000000n };
const MID = keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }], [M.loanToken, M.collateralToken, M.oracle, M.irm, M.lltv]));
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)", "function deposit(uint256,address) returns (uint256)", "function convertToAssets(uint256) view returns (uint256)"]);
async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("1000") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex, value = 0n) { const h = await w.sendTransaction({ to, data, value, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }
const fail = (m: string) => { console.error("FAIL", m); process.exit(1); };

await test.setBalance({ address: dep.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraAutoYield.sol/AmphoraAutoYield.json", "utf8"));
const dw = createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: dep });
const ay = (await pub.waitForTransactionReceipt({ hash: await dw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [MORPHO, dep.address], chain }) })).contractAddress!;
console.log("AmphoraAutoYield", ay);

// From a V1 vault with deposit room into the best other USDC vault that still takes deposits and has liquidity.
// Only the source needs free liquidity (the move withdraws from it); the target only has to accept deposits.
const vaults = (await morphoVaults()).filter((v) => v.asset.address.toLowerCase() === USDC.toLowerCase() && v.roomUsd !== 0);
const low = vaults.filter((v) => (v.roomUsd ?? 0) > 5_000 && (v.liquidShare ?? 0) > 0.1).sort((a, b) => a.apy - b.apy)[0];
// The keeper only moves into a vault with some free liquidity. Mainnet rates may not offer a better such vault today,
// so the test picks the most liquid other vault and presents it to the keeper as the better one: this checks the move, not the market.
const high = vaults.filter((v) => v.address !== low?.address && (v.liquidShare ?? 0) > 0.05).sort((a, b) => (b.liquidShare ?? 0) - (a.liquidShare ?? 0))[0];
const ranked = vaults.map((v) => (v.address === high?.address ? { ...v, apy: Math.max(...vaults.map((x) => x.apy)) + 1 } : v));
if (!low || !high) fail("need two USDC vaults");
console.log("vaults", low.name, low.apy.toFixed(2) + "%", "→", high.name, "(liquid share " + ((high.liquidShare ?? 0) * 100).toFixed(1) + "%)");

const user = `0x${"5e5e".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
const wu = await as(user), whale = await as(MORPHO);
await send(whale, USDC, encodeFunctionData({ abi, functionName: "transfer", args: [user, 1_000_000_000n] }));
await send(wu, USDC, encodeFunctionData({ abi, functionName: "approve", args: [low.address, 1_000_000_000n] }));
await send(wu, low.address, encodeFunctionData({ abi, functionName: "deposit", args: [1_000_000_000n, user] }));
for (const v of [low, high]) await send(wu, v.address, encodeFunctionData({ abi, functionName: "approve", args: [ay, 2n ** 256n - 1n] }));
await send(wu, ay, encodeFunctionData({ abi: autoYieldAbi, functionName: "setVaults", args: [[low.address, high.address], true, 86_400n] }));

const items = [{ user, asset: USDC, minGapPts: -100 }];
const r1 = await runAutoYield({ client: pub, send: true, items, contract: ay, key: KEY, vaults: ranked });
console.log(JSON.stringify(r1.results ?? r1));
const inHigh = await pub.readContract({ address: high.address, abi, functionName: "balanceOf", args: [user] });
const val = await pub.readContract({ address: high.address, abi, functionName: "convertToAssets", args: [inHigh] });
console.log("now in", high.name, Number(val) / 1e6, "USDC");
if (!(val > 997_000_000n) || (await pub.readContract({ address: low.address, abi, functionName: "balanceOf", args: [user] })) !== 0n) fail("auto-yield move");

// Auto-repay: a Morpho loan in USDC, repaid from the deposit's yield.
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "deposit" }), parseEther("50"));
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "approve", args: [MORPHO, parseEther("50")] }));
await send(wu, MORPHO, encodeFunctionData({ abi: morphoAbi, functionName: "supplyCollateral", args: [M, parseEther("50"), user, "0x"] }));
await send(wu, MORPHO, encodeFunctionData({ abi: morphoAbi, functionName: "borrow", args: [M, 300_000_000n, 0n, user, user] }));
await send(wu, ay, encodeFunctionData({ abi: autoYieldAbi, functionName: "setRepayMorpho", args: [high.address, M, val - 5_000_000n, 1_000_000n, 86_400n] }));
await test.increaseTime({ seconds: 86_401 }); await test.mine({ blocks: 1 });
const before = (await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [MID, user] }))[1];
const r2 = await runAutoYield({ client: pub, send: true, items, contract: ay, key: KEY, vaults: ranked });
console.log(JSON.stringify(r2.results ?? r2));
const after = (await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [MID, user] }))[1];
console.log("borrow shares", before.toString(), "→", after.toString());
if (!(after < before)) fail("auto-repay");
if ((await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [ay] })) !== 0n) fail("contract kept USDC");
console.log("OK: deposit moved to the better vault, then its yield repaid the lender's Morpho loan");
