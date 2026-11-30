/**
 * Fork test on real HyperLend: (1) a borrow limit order placed by wallet A is filled by the keeper once its cap is met,
 * (2) A hands the whole loan to wallet B (which accepted it), (3) B closes it with its own collateral in one go.
 * Run: SWAP_EXCLUDED_SOURCES=uscore-prop,metric-propamm npx tsx scripts/forkLoanTools.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { AAVE_MARKETS, reserveTokensAbi } from "../lib/aave";
import { MORPHO, delegationAbi, migratorAbi, migratorExtraAbi, rateOrderAbi } from "../lib/morpho";
import { runRateOrders } from "../lib/rateOrders";
import { swapBuild, swapQuote } from "../lib/swap";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const dep = privateKeyToAccount(KEY);
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
const WHYPE = "0x5555555555555555555555555555555555555555" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
const HL = AAVE_MARKETS.hyperlend;
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function getUserAccountData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256)"]);
async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("1000") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex, value = 0n) { const h = await w.sendTransaction({ to, data, value, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }
const fail = (m: string) => { console.error("FAIL", m); process.exit(1); };
const bal = (t: Address, u: Address) => pub.readContract({ address: t, abi, functionName: "balanceOf", args: [u] });

await test.setBalance({ address: dep.address, value: parseEther("10") });
const dw = createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: dep });
const deploy = async (name: string, args: unknown[]) => { const a = JSON.parse(readFileSync(`contracts/out/src/${name}.sol/${name}.json`, "utf8")); return (await pub.waitForTransactionReceipt({ hash: await dw.deployContract({ abi: a.abi, bytecode: a.bytecode, args, chain }) })).contractAddress!; };
const ro = await deploy("AmphoraRateOrder", [MORPHO, dep.address]);
const mg = await deploy("AmphoraMigrator", [MORPHO, ROUTER]);
await pub.waitForTransactionReceipt({ hash: await dw.writeContract({ address: ro, abi: rateOrderAbi, functionName: "allowPool", args: [HL.pool, HL.dataProvider], chain }) });
await pub.waitForTransactionReceipt({ hash: await dw.writeContract({ address: mg, abi: migratorAbi, functionName: "allowPool", args: [HL.pool, HL.dataProvider], chain }) });
console.log("AmphoraRateOrder", ro, "AmphoraMigrator", mg);

const rnd = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0");
const A = `0x${"6a6a".padEnd(32, "0")}${rnd()}` as Address, B = `0x${"6b6b".padEnd(32, "0")}${rnd()}` as Address;
const wa = await as(A), wb = await as(B);
const [aW] = await pub.readContract({ address: HL.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [WHYPE] });
const [, , vU] = await pub.readContract({ address: HL.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [USDC] });

// 1. Rate order on HyperLend with a generous cap (50%).
await send(wa, WHYPE, encodeFunctionData({ abi, functionName: "deposit" }), parseEther("100"));
await send(wa, WHYPE, encodeFunctionData({ abi, functionName: "approve", args: [ro, parseEther("100")] }));
await send(wa, vU, encodeFunctionData({ abi: delegationAbi, functionName: "approveDelegation", args: [ro, 1_000_000_000n] }));
const expiry = BigInt(Number((await pub.getBlock()).timestamp) + 86400);
await send(wa, ro, encodeFunctionData({ abi: rateOrderAbi, functionName: "placeAave", args: [HL.pool, WHYPE, USDC, parseEther("100"), 1_000_000_000n, 5n * 10n ** 17n, expiry] }));
const r1 = await runRateOrders({ client: pub, send: true, contract: ro, key: KEY });
console.log("1.", JSON.stringify(r1.results ?? r1));
if ((await bal(USDC, A)) !== 1_000_000_000n || (await bal(vU, A)) === 0n) fail("rate order not filled");

// 2. Hand the loan to B.
await send(wb, mg, encodeFunctionData({ abi: migratorExtraAbi, functionName: "setAcceptFrom", args: [A, true] }));
await send(wb, vU, encodeFunctionData({ abi: delegationAbi, functionName: "approveDelegation", args: [mg, 1_100_000_000n] }));
await send(wa, aW, encodeFunctionData({ abi, functionName: "approve", args: [mg, 2n ** 256n - 1n] }));
await send(wa, mg, encodeFunctionData({ abi: migratorExtraAbi, functionName: "transferAave", args: [HL.pool, WHYPE, USDC, B] }));
console.log("2. loan moved to B: debt", Number(await bal(vU, B)) / 1e6, "USDC, collateral", Number(await bal(aW, B)) / 1e18, "WHYPE");
if ((await bal(vU, A)) !== 0n || (await bal(aW, A)) !== 0n || (await bal(vU, B)) === 0n) fail("transfer");

// 3. B closes it with its collateral.
await send(wb, aW, encodeFunctionData({ abi, functionName: "approve", args: [mg, 2n ** 256n - 1n] }));
const before = await bal(USDC, B);
let done = false;
for (const s of [50, 100, 200]) {
  try {
    const coll = await bal(aW, B);
    const q = await swapQuote(WHYPE, USDC, coll);
    const b = await swapBuild(q.routeSummary, mg, s);
    await send(wb, mg, encodeFunctionData({ abi: migratorExtraAbi, functionName: "closeAave", args: [HL.pool, WHYPE, USDC, b.data, (BigInt(b.amountOut) * BigInt(10_000 - s)) / 10_000n] }));
    done = true; break;
  } catch (e) { console.log("  retry:", String((e as Error).message).slice(0, 80)); }
}
if (!done || (await bal(vU, B)) !== 0n) fail("closeAave");
console.log("3. closed; B got", Number((await bal(USDC, B)) - before) / 1e6, "USDC back");
for (const [n, c] of [["order", ro], ["migrator", mg]] as const) for (const t of [USDC, WHYPE]) if ((await bal(t, c)) !== 0n) fail(`${n} kept a balance`);
console.log("OK: rate order filled, loan handed to another wallet, then closed with its collateral");
