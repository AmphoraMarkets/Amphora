/**
 * Fork test for auto-refinance: deploys AmphoraRefinancer on a local HyperEVM fork (hardhat node on :8545), opens a
 * WHYPE/USDC loan in the 77% market, approves it and the cheaper 62.5% market with a third of today's rate gap, runs one keeper
 * pass through lib/refinancer and checks the whole loan moved.
 * Run: npx tsx scripts/forkRefinancer.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { runRefinancer } from "../lib/refinancer";
import { refinancerAbi } from "../lib/morpho";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const keeper = privateKeyToAccount(KEY);
const MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD" as Address;
const WHYPE = "0x5555555555555555555555555555555555555555" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
const ORACLE = "0x194FFF37872BAC3531a41fA5C426090ff84f4f31" as Address, IRM = "0xD4a426F010986dCad727e8dd6eed44cA4A9b7483" as Address;
const SRC = { id: "0xd7d38220652d19c87099c3b23de9a70a1893620a050c635d1a94bd947c9c59a8" as Hex, p: { loanToken: USDC, collateralToken: WHYPE, oracle: ORACLE, irm: IRM, lltv: 770000000000000000n } };
const DST = { id: "0xd13b1bad542045a8dc729fa0ffcc4f538b9771592c2666e1f09667dcf85804fc" as Hex, p: { ...SRC.p, lltv: 625000000000000000n } };
const MP = "(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)";
const abi = parseAbi([`function supplyCollateral(${MP},uint256,address,bytes)`, `function borrow(${MP},uint256,uint256,address,address) returns (uint256,uint256)`, "function setAuthorization(address,bool)", "function position(bytes32,address) view returns (uint256,uint128,uint128)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)", "function price() view returns (uint256)"]);

async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("10") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex) { const h = await w.sendTransaction({ to, data, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }

const borrower = `0x${"0d0d".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
await test.setBalance({ address: keeper.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraRefinancer.sol/AmphoraRefinancer.json", "utf8"));
const kw = createWalletClient({ chain, transport: http(RPC), account: keeper });
const dh = await kw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [MORPHO, keeper.address], chain });
const refinancer = (await pub.waitForTransactionReceipt({ hash: dh })).contractAddress!;
console.log("AmphoraRefinancer", refinancer);
const price = await pub.readContract({ address: ORACLE, abi, functionName: "price" });
const borrowAmt = (((parseEther("100") * price) / 10n ** 36n) * 30n) / 100n; // 30% LTV
// The keeper prices the target with the moved debt already in it (utilisation rises), so the test must too.
const [r1, r2] = await Promise.all([[SRC, 0n], [DST, borrowAmt]].map(([m, d]) => pub.readContract({ address: refinancer, abi: refinancerAbi, functionName: "rateWith", args: [(m as typeof SRC).p, d as bigint] })));
console.log("APR now: 77% market", ((Number(r1) / 1e18) * 31536000 * 100).toFixed(2), "% · 62.5% market (with the moved debt)", ((Number(r2) / 1e18) * 31536000 * 100).toFixed(2), "%");
// The gap between the two markets is live data. Ask for a third of today's gap (it was a fixed 1 point, which fails on
// days the markets sit closer); if the target is not cheaper at all today there is nothing to test.
const gapBps = Math.floor(((Number(r1) - Number(r2)) / 1e18) * 31536000 * 10_000);
if (gapBps < 30) { console.log(`SKIP: the 62.5% market is not cheaper today (gap ${gapBps} bps)`); process.exit(0); }
const minGap = Math.max(10, Math.floor(gapBps / 3)); // the contract needs at least 10 bps, measured after the moved debt lands

const wm = await as(MORPHO), wu = await as(borrower);
await send(wm, WHYPE, encodeFunctionData({ abi, functionName: "transfer", args: [borrower, parseEther("100")] }));
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "approve", args: [MORPHO, parseEther("100")] }));
await send(wu, MORPHO, encodeFunctionData({ abi, functionName: "supplyCollateral", args: [SRC.p, parseEther("100"), borrower, "0x"] }));
await send(wu, MORPHO, encodeFunctionData({ abi, functionName: "borrow", args: [SRC.p, borrowAmt, 0n, borrower, borrower] }));
await send(wu, MORPHO, encodeFunctionData({ abi, functionName: "setAuthorization", args: [refinancer, true] }));
await send(wu, refinancer, encodeFunctionData({ abi: refinancerAbi, functionName: "setRule", args: [[SRC.id, DST.id], minGap, 6000] }));
console.log("loan opened in the 77% market:", Number(borrowAmt) / 1e6, "USDC");

const r = await runRefinancer({ client: pub, send: true, users: [borrower], refinancer, key: KEY });
console.log(JSON.stringify(r, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
const [a, b] = await Promise.all([SRC, DST].map((m) => pub.readContract({ address: MORPHO, abi, functionName: "position", args: [m.id, borrower] })));
console.log("after: old market shares", a[1], "collateral", a[2], "· new market shares", b[1], "collateral", b[2]);
if (!(a[1] === 0n && a[2] === 0n && b[1] > 0n && b[2] === parseEther("100"))) { console.error("FAIL"); process.exit(1); }
console.log("OK: auto-refinance moved the loan to the cheaper market");
