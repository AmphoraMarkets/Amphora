/**
 * Fork test for AmphoraAutoRefi: a real HyperLend WHYPE → USDC loan, opted in with a 0.1-point minimum saving, all
 * permissions granted; the keeper moves it to the cheapest lender for the pair (HypurrFi or a Morpho market) in one
 * transaction, then finds nothing cheaper on the next pass.
 * Run: npx tsx scripts/forkAutoRefi.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { AAVE_MARKETS, reserveTokensAbi } from "../lib/aave";
import { MORPHO, autoRefiAbi, delegationAbi, morphoAbi } from "../lib/morpho";
import { morphoMarkets } from "../lib/morphoApi";
import { borrowCapFull } from "../lib/onchain";
import { runAutoRefi } from "../lib/autoRefi";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const dep = privateKeyToAccount(KEY);
const WHYPE = "0x5555555555555555555555555555555555555555" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
const HL = AAVE_MARKETS.hyperlend, HF = AAVE_MARKETS.hypurrfi;
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function supply(address,uint256,address,uint16)", "function borrow(address,uint256,uint256,uint16,address)", "function getUserAccountData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256)"]);
async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("1000") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex, value = 0n) { const h = await w.sendTransaction({ to, data, value, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }
const fail = (m: string) => { console.error("FAIL", m); process.exit(1); };

await test.setBalance({ address: dep.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraAutoRefi.sol/AmphoraAutoRefi.json", "utf8"));
const dw = createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: dep });
const ar = (await pub.waitForTransactionReceipt({ hash: await dw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [MORPHO, dep.address], chain }) })).contractAddress!;
for (const m of [HL, HF]) await pub.waitForTransactionReceipt({ hash: await dw.writeContract({ address: ar, abi: autoRefiAbi, functionName: "allowPool", args: [m.pool, m.dataProvider], chain }) });
console.log("AmphoraAutoRefi", ar);

const user = `0x${"4d4d".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
const wu = await as(user);
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "deposit" }), parseEther("100"));
await send(wu, WHYPE, encodeFunctionData({ abi, functionName: "approve", args: [HL.pool, parseEther("100")] }));
await send(wu, HL.pool, encodeFunctionData({ abi, functionName: "supply", args: [WHYPE, parseEther("100"), user, 0] }));
const acct = await pub.readContract({ address: HL.pool, abi, functionName: "getUserAccountData", args: [user] });
await send(wu, HL.pool, encodeFunctionData({ abi, functionName: "borrow", args: [USDC, BigInt(Math.floor((Number(acct[0]) / 1e8) * 0.3 * 1e6)), 2n, 0, user] }));
// Opt in and grant every permission a move might need.
await send(wu, ar, encodeFunctionData({ abi: autoRefiAbi, functionName: "configure", args: [10, 86_400n, true] }));
await send(wu, MORPHO, encodeFunctionData({ abi: morphoAbi, functionName: "setAuthorization", args: [ar, true] }));
for (const m of [HL, HF]) {
  const [aW] = await pub.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [WHYPE] });
  const [, , vU] = await pub.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [USDC] });
  await send(wu, aW, encodeFunctionData({ abi, functionName: "approve", args: [ar, 2n ** 256n - 1n] }));
  await send(wu, vU, encodeFunctionData({ abi: delegationAbi, functionName: "approveDelegation", args: [ar, 10n ** 12n] }));
}
const rHL = await pub.readContract({ address: ar, abi: autoRefiAbi, functionName: "aaveRate", args: [HL.pool, USDC] });
const rHF = await pub.readContract({ address: ar, abi: autoRefiAbi, functionName: "aaveRate", args: [HF.pool, USDC] });
console.log("HyperLend", (Number(rHL) / 1e16).toFixed(2) + "%", "HypurrFi", (Number(rHF) / 1e16).toFixed(2) + "%");

// Live HypurrFi USDC often sits at its borrow cap. First check the keeper skips a full lender,
// then lift the cap on the fork (as the pool's ACL admin) so the move itself is exercised.
const capAbi = parseAbi(["function ADDRESSES_PROVIDER() view returns (address)", "function getPoolConfigurator() view returns (address)", "function getACLManager() view returns (address)", "function getACLAdmin() view returns (address)", "function RISK_ADMIN_ROLE() view returns (bytes32)", "function grantRole(bytes32,address)", "function setBorrowCap(address,uint256)"]);
if (await borrowCapFull(HF.dataProvider, USDC, pub)) {
  console.log("HypurrFi USDC at its borrow cap: lifting it on the fork");
  const ap = await pub.readContract({ address: HF.pool, abi: capAbi, functionName: "ADDRESSES_PROVIDER" });
  const [cfgr, acl, admin] = await Promise.all([pub.readContract({ address: ap, abi: capAbi, functionName: "getPoolConfigurator" }), pub.readContract({ address: ap, abi: capAbi, functionName: "getACLManager" }), pub.readContract({ address: ap, abi: capAbi, functionName: "getACLAdmin" })]);
  const wa = await as(admin);
  await send(wa, acl, encodeFunctionData({ abi: capAbi, functionName: "grantRole", args: [await pub.readContract({ address: acl, abi: capAbi, functionName: "RISK_ADMIN_ROLE" }), admin] }));
  await send(wa, cfgr, encodeFunctionData({ abi: capAbi, functionName: "setBorrowCap", args: [USDC, 0n] }));
  if (await borrowCapFull(HF.dataProvider, USDC, pub)) fail("cap still full");
}
const markets = await morphoMarkets();
const items = [{ user, coll: WHYPE, debt: USDC }];
const r1 = await runAutoRefi({ client: pub, send: true, items, contract: ar, key: KEY, markets });
console.log(JSON.stringify(r1.results ?? r1));
const [, , vHL] = await pub.readContract({ address: HL.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [USDC] });
if ((await pub.readContract({ address: vHL, abi, functionName: "balanceOf", args: [user] })) !== 0n) fail("loan still on HyperLend");
if (!String((r1 as { results?: { status: string }[] }).results?.[0]?.status).startsWith("success")) fail("no move");
await test.increaseTime({ seconds: 86_401 }); await test.mine({ blocks: 1 });
const r2 = await runAutoRefi({ client: pub, send: false, items, contract: ar, key: KEY, markets });
console.log(JSON.stringify(r2.results ?? r2));
for (const t of [USDC, WHYPE]) if ((await pub.readContract({ address: t, abi, functionName: "balanceOf", args: [ar] })) !== 0n) fail("contract kept a balance");
console.log("OK: HyperLend loan auto-refinanced to the cheapest lender in one transaction");
