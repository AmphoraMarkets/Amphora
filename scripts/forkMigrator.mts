/**
 * Fork test for AmphoraMigrator on real HyperLend and Morpho:
 *  A. HyperLend debt swap: a WHYPE-backed USDC loan becomes a USD₮0 loan in the same pool;
 *  B. HyperLend → Morpho: the whole loan moves into Morpho's WHYPE/USD₮0 market;
 *  C. Morpho debt swap: the USD₮0 debt becomes USDC in Morpho's WHYPE/USDC market;
 *  D. Morpho → Felix: the loan becomes a Felix HYPE-branch trove (feUSD swapped to repay the USDC).
 * Run: SWAP_EXCLUDED_SOURCES=uscore-prop,metric-propamm npx tsx scripts/forkMigrator.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { AAVE_MARKETS, reserveTokensAbi } from "../lib/aave";
import { MORPHO, delegationAbi, migratorAbi, morphoAbi } from "../lib/morpho";
import { FELIX, hintHelpersAbi, troveId, troveManagerAbi } from "../lib/felix";
import { sizeDebtSwap } from "../lib/debtSwap";
import { swapBuild, swapQuote } from "../lib/swap";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const dep = privateKeyToAccount(KEY);
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
const WHYPE = "0x5555555555555555555555555555555555555555" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address, USDT0 = "0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb" as Address;
const IRM = "0xD4a426F010986dCad727e8dd6eed44cA4A9b7483" as Address;
const M_USDT0 = { loanToken: USDT0, collateralToken: WHYPE, oracle: "0x8f36DF5a5a9Fc1238d03401b96Aa411D6eBcA973" as Address, irm: IRM, lltv: 625000000000000000n };
const M_USDC = { loanToken: USDC, collateralToken: WHYPE, oracle: "0x194FFF37872BAC3531a41fA5C426090ff84f4f31" as Address, irm: IRM, lltv: 770000000000000000n };
const HL = AAVE_MARKETS.hyperlend;
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function supply(address,uint256,address,uint16)", "function borrow(address,uint256,uint256,uint16,address)", "function getUserAccountData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256)"]);

async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("1000") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex, value = 0n) { const h = await w.sendTransaction({ to, data, value, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }
const bal = (t: Address, u: Address) => pub.readContract({ address: t, abi, functionName: "balanceOf", args: [u] });
const tokens = async (asset: Address) => pub.readContract({ address: HL.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [asset] });
const mid = (m: typeof M_USDC) => import("viem").then(({ keccak256, encodeAbiParameters }) => keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address" }, { type: "uint256" }], [m.loanToken, m.collateralToken, m.oracle, m.irm, m.lltv])));
const quote = async (i: string, o: string, a: bigint) => BigInt((await swapQuote(i as Address, o as Address, a)).routeSummary.amountOut);
const fail = (m: string) => { console.error("FAIL", m); process.exit(1); };

// Retry a step with a fresh route: fork pools drift from the live ones the router quotes against.
async function tries<T>(n: number, f: (i: number) => Promise<T>) { let e: unknown; for (let i = 0; i < n; i++) { try { return await f(i); } catch (x) { e = x; console.log("  retry:", String((x as Error).message).slice(0, 90)); } } throw e; }

await test.setBalance({ address: dep.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraMigrator.sol/AmphoraMigrator.json", "utf8"));
const dw = createWalletClient({ chain, transport: http(RPC), account: dep });
const mg = (await pub.waitForTransactionReceipt({ hash: await dw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [MORPHO, ROUTER], chain }) })).contractAddress!;
await pub.waitForTransactionReceipt({ hash: await dw.writeContract({ address: mg, abi: migratorAbi, functionName: "allowPool", args: [HL.pool, HL.dataProvider], chain }) });
console.log("AmphoraMigrator", mg);

const user = `0x${"2b2b".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
const wu = await as(user);
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "deposit" }), parseEther("200"));
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "approve", args: [HL.pool, parseEther("200")] }));
await send(wu, HL.pool, encodeFunctionData({ abi, functionName: "supply", args: [WHYPE, parseEther("200"), user, 0] }));
const acct = await pub.readContract({ address: HL.pool, abi, functionName: "getUserAccountData", args: [user] });
const borrow = BigInt(Math.floor((Number(acct[0]) / 1e8) * 0.35 * 1e6)); // 35% LTV: fits every target market
// The target Morpho markets can be fully lent out on mainnet; on the fork, top each one up so the moves below have room.
const supplyAbi = parseAbi(["function supply((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256, uint256)"]);
for (const m of [M_USDT0, M_USDC]) {
  const k = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [await mid(m)] });
  const need = borrow * 3n;
  if (k[0] - k[2] >= need) continue;
  const holder = await as((await tokens(m.loanToken))[0]); // HyperLend's aToken holds plenty of the loan token
  await send(holder, m.loanToken, encodeFunctionData({ abi, functionName: "approve", args: [MORPHO, need] }));
  await send(holder, MORPHO, encodeFunctionData({ abi: supplyAbi, functionName: "supply", args: [m, need, 0n, holder.account.address, "0x"] }));
  console.log(`seeded Morpho ${m.loanToken === USDT0 ? "USD₮0" : "USDC"} market with ${Number(need) / 1e6}`);
}
await send(wu, HL.pool, encodeFunctionData({ abi, functionName: "borrow", args: [USDC, borrow, 2n, 0, user] }));
const [, , vUsdc] = await tokens(USDC);
const [aWhype, , vUsdt] = await tokens(WHYPE).then(async (w) => [w[0], 0, (await tokens(USDT0))[2]] as const);
console.log("HyperLend loan:", Number(borrow) / 1e6, "USDC");

// A. HyperLend debt swap USDC → USD₮0.
await tries(3, async (i) => {
  const old = await bal(vUsdc, user);
  if (old === 0n) return; // an earlier attempt went through after a slow RPC reply
  const s = await sizeDebtSwap(USDC, USDT0, old, quote, async (ti, to, a, sl) => { const r = await swapQuote(ti as Address, to as Address, a); const b = await swapBuild(r.routeSummary, mg, sl); return { data: b.data, amountOut: BigInt(b.amountOut) }; }, [50, 100, 200][i]);
  await send(wu, vUsdt, encodeFunctionData({ abi: delegationAbi, functionName: "approveDelegation", args: [mg, s.maxBorrow] }));
  await send(wu, mg, encodeFunctionData({ abi: migratorAbi, functionName: "aaveDebtSwap", args: [HL.pool, USDC, USDT0, s.maxBorrow, s.swapData] }));
  console.log(`A. debt swap: ${Number(old) / 1e6} USDC → ${Number(s.maxBorrow) / 1e6} USD₮0 (cost ≈ ${(s.costBps / 100).toFixed(2)}%)`);
});
if ((await bal(vUsdc, user)) !== 0n || (await bal(vUsdt, user)) === 0n) fail("HyperLend debt swap");

// B. HyperLend → Morpho WHYPE/USD₮0.
await send(wu, MORPHO, encodeFunctionData({ abi: morphoAbi, functionName: "setAuthorization", args: [mg, true] }));
await send(wu, aWhype, encodeFunctionData({ abi, functionName: "approve", args: [mg, 2n ** 256n - 1n] }));
await send(wu, mg, encodeFunctionData({ abi: migratorAbi, functionName: "aaveToMorpho", args: [HL.pool, M_USDT0] }));
const pT = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [await mid(M_USDT0), user] });
console.log("B. moved to Morpho:", Number(pT[2]) / 1e18, "WHYPE collateral, borrow shares", pT[1].toString());
if ((await bal(vUsdt, user)) !== 0n || (await bal(aWhype, user)) !== 0n || pT[2] === 0n || pT[1] === 0n) fail("HyperLend → Morpho");

// C. Morpho debt swap USD₮0 → USDC.
await tries(3, async (i) => {
  const [, , tba, tbs] = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [await mid(M_USDT0)] });
  const p = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [await mid(M_USDT0), user] });
  if (p[1] === 0n) return;
  const old = (BigInt(p[1]) * (BigInt(tba) + 1n)) / (BigInt(tbs) + 1_000_000n) + 1n;
  const s = await sizeDebtSwap(USDT0, USDC, old, quote, async (ti, to, a, sl) => { const r = await swapQuote(ti as Address, to as Address, a); const b = await swapBuild(r.routeSummary, mg, sl); return { data: b.data, amountOut: BigInt(b.amountOut) }; }, [50, 100, 200][i]);
  await send(wu, mg, encodeFunctionData({ abi: migratorAbi, functionName: "morphoDebtSwap", args: [M_USDT0, M_USDC, s.maxBorrow, s.swapData] }));
  console.log(`C. Morpho debt swap: ${Number(old) / 1e6} USD₮0 → ${Number(s.maxBorrow) / 1e6} USDC`);
});
const pA = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [await mid(M_USDT0), user] });
const pB = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [await mid(M_USDC), user] });
if (pA[1] !== 0n || pA[2] !== 0n || pB[2] === 0n || pB[1] === 0n) fail("Morpho debt swap");
// D. Morpho WHYPE/USDC → Felix HYPE trove at 7%.
const HB = FELIX.branches.HYPE;
await pub.waitForTransactionReceipt({ hash: await dw.writeContract({ address: mg, abi: migratorAbi, functionName: "allowFelixBranch", args: [HB.collIndex, HB.bo, WHYPE], chain }) });
await pub.waitForTransactionReceipt({ hash: await dw.writeContract({ address: mg, abi: migratorAbi, functionName: "setFeUsd", args: [FELIX.feUSD], chain }) });
await tries(3, async (i) => {
  const p = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [await mid(M_USDC), user] });
  if (p[1] === 0n) return;
  const [, , tba, tbs] = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [await mid(M_USDC)] });
  const old = (BigInt(p[1]) * (BigInt(tba) + 1n)) / (BigInt(tbs) + 1_000_000n) + 1n;
  const s = await sizeDebtSwap(USDC, FELIX.feUSD, old, quote, async (ti, to, a, sl) => { const r = await swapQuote(ti as Address, to as Address, a); const b = await swapBuild(r.routeSummary, mg, sl); return { data: b.data, amountOut: BigInt(b.amountOut) }; }, [50, 100, 200][i]);
  const rate = 7n * 10n ** 16n;
  const fee = await pub.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictOpenTroveUpfrontFee", args: [HB.collIndex, s.maxBorrow, rate] });
  await send(wu, mg, encodeFunctionData({ abi: migratorAbi, functionName: "morphoToFelix", args: [M_USDC, { branch: HB.collIndex, ownerIndex: 0n, bold: s.maxBorrow, rate, maxFee: (fee * 11n) / 10n + 1n }, s.swapData] }));
  console.log(`D. Morpho → Felix: ${Number(old) / 1e6} USDC → ${Number(s.maxBorrow) / 1e18} feUSD trove`);
});
const tid = troveId(user, 0n);
const st = await pub.readContract({ address: HB.tm, abi: troveManagerAbi, functionName: "getTroveStatus", args: [tid] });
const pD = await pub.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [await mid(M_USDC), user] });
if (st !== 1 || pD[1] !== 0n || pD[2] !== 0n) fail("Morpho → Felix");
for (const t of [USDC, USDT0, WHYPE, FELIX.feUSD]) if ((await bal(t, mg)) !== 0n) fail("migrator kept a balance");
console.log("OK: HyperLend debt swap, HyperLend → Morpho, Morpho debt swap and Morpho → Felix all done in one transaction each");
