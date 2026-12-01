/**
 * Fork test for AmphoraAaveGuard on HyperLend: supply WHYPE, borrow USDC to health ~1.3, set a guard (protect at 1.35
 * → 1.6, so it is already triggered), run the keeper (expects health ≈ 1.6), then set a stop above the price and run
 * again (expects the USDC loan fully repaid and USDC returned).
 * Run: SWAP_EXCLUDED_SOURCES=uscore-prop,metric-propamm npx tsx scripts/forkAaveGuard.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { runAaveGuard } from "../lib/aaveGuard";
import { AAVE_MARKETS, aaveGuardAbi, reserveTokensAbi } from "../lib/aave";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const keeper = privateKeyToAccount(KEY);
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
const WHYPE = "0x5555555555555555555555555555555555555555" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
const HL = AAVE_MARKETS.hyperlend;
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function supply(address,uint256,address,uint16)", "function borrow(address,uint256,uint256,uint16,address)", "function getUserAccountData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256)"]);

async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("1000") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex, value = 0n) { const h = await w.sendTransaction({ to, data, value, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }
const hf = async (u: Address) => Number((await pub.readContract({ address: HL.pool, abi, functionName: "getUserAccountData", args: [u] }))[5]) / 1e18;

const user = `0x${"1a1a".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
await test.setBalance({ address: keeper.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraAaveGuard.sol/AmphoraAaveGuard.json", "utf8"));
const kw = createWalletClient({ chain, transport: http(RPC), account: keeper });
const guard = (await pub.waitForTransactionReceipt({ hash: await kw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [ROUTER, keeper.address], chain }) })).contractAddress!;
await pub.waitForTransactionReceipt({ hash: await kw.writeContract({ address: guard, abi: aaveGuardAbi.concat(parseAbi(["function allowPool(address,address)"])), functionName: "allowPool", args: [HL.pool, HL.dataProvider], chain }) });
console.log("AmphoraAaveGuard", guard);

const wu = await as(user);
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "deposit" }), parseEther("200"));
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "approve", args: [HL.pool, parseEther("200")] }));
await send(wu, HL.pool, encodeFunctionData({ abi, functionName: "supply", args: [WHYPE, parseEther("200"), user, 0] }));
const acct = await pub.readContract({ address: HL.pool, abi, functionName: "getUserAccountData", args: [user] });
const borrowUsd = (Number(acct[0]) / 1e8) * (Number(acct[3]) / 1e4) / 1.3; // health ≈ 1.3
await send(wu, HL.pool, encodeFunctionData({ abi, functionName: "borrow", args: [USDC, BigInt(Math.floor(borrowUsd * 1e6)), 2n, 0, user] }));
const [aWhype] = await pub.readContract({ address: HL.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [WHYPE] });
await send(wu, aWhype, encodeFunctionData({ abi, functionName: "approve", args: [guard, 2n ** 256n - 1n] }));
await send(wu, guard, encodeFunctionData({ abi: aaveGuardAbi, functionName: "setGuard", args: [HL.pool, WHYPE, USDC, 1350000000000000000n, 1600000000000000000n, 0n, 0n, 300] })); // 3%: the fork excludes oracle-priced AMMs, so its depth is thinner than live
console.log("loan opened, health", (await hf(user)).toFixed(3));

const items = [{ user, lender: "hyperlend", coll: WHYPE, debt: USDC }];
const r1 = await runAaveGuard({ client: pub, send: true, items, guard, key: KEY });
console.log(JSON.stringify(r1));
const h1 = await hf(user);
console.log("after protect, health", h1.toFixed(3));
if (!(h1 > 1.5 && h1 < 1.7)) { console.error("FAIL protect"); process.exit(1); }

const px = await pub.readContract({ address: guard, abi: aaveGuardAbi, functionName: "price", args: [HL.pool, WHYPE] });
await send(wu, guard, encodeFunctionData({ abi: aaveGuardAbi, functionName: "setGuard", args: [HL.pool, WHYPE, USDC, 0n, 0n, (px * 101n) / 100n, 0n, 300] })); // fork pools already moved by the protect swap, so allow more room
const usdcBefore = await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [user] });
const r2 = await runAaveGuard({ client: pub, send: true, items, guard, key: KEY });
console.log(JSON.stringify(r2));
const after = await pub.readContract({ address: HL.pool, abi, functionName: "getUserAccountData", args: [user] });
const got = (await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [user] })) - usdcBefore;
console.log("after stop: debt (base)", after[1], "· USDC returned", Number(got) / 1e6);
if (!(after[1] === 0n && got > 0n)) { console.error("FAIL stop"); process.exit(1); }
console.log("OK: HyperLend loan protected to its target, then closed by a stop");
