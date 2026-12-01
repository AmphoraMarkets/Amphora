/**
 * Fork test for AmphoraFelixGuard on Felix's HYPE branch: open a trove at a collateral ratio of ~1.45, make the guard
 * its remove manager, set protect at 1.5 → 1.8 (already triggered), run the keeper (expects ≈1.8), then set a stop above
 * the price and run again (expects the trove closed and USDC returned to the owner).
 * Run: SWAP_EXCLUDED_SOURCES=uscore-prop,metric-propamm npx tsx scripts/forkFelixGuard.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { FELIX, borrowerOpsAbi, felixGuardAbi, hintHelpersAbi, managersAbi, troveId, troveManagerAbi } from "../lib/felix";
import { runFelixGuard, USDC } from "../lib/felixGuard";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chainId = Number(await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) })).json().then((j) => j.result));
const chain = { id: chainId, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const keeper = privateKeyToAccount(KEY);
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address, MORPHO = "0x68e37dE8d93d3496ae143F2E900490f6280C57cD" as Address;
const B = FELIX.branches.HYPE;
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
async function as(a: Address) { await test.setBalance({ address: a, value: parseEther("100000") }); await test.impersonateAccount({ address: a }); return createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: a }); }
async function send(w: Awaited<ReturnType<typeof as>>, to: Address, data: Hex, value = 0n) { const h = await w.sendTransaction({ to, data, value, chain }); const r = await pub.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error(`tx to ${to} reverted`); }
const icrOf = async (g: Address, id: bigint) => Number((await pub.simulateContract({ account: keeper, address: g, abi: felixGuardAbi, functionName: "state", args: [B.collIndex, id] })).result[3]) / 1e18;

await test.setBalance({ address: keeper.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraFelixGuard.sol/AmphoraFelixGuard.json", "utf8"));
const kw = createWalletClient({ chain, transport: http(RPC, { timeout: 180_000 }), account: keeper });
const guard = (await pub.waitForTransactionReceipt({ hash: await kw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [MORPHO, ROUTER, USDC, FELIX.feUSD, keeper.address], chain }) })).contractAddress!;
await pub.waitForTransactionReceipt({ hash: await kw.writeContract({ address: guard, abi: felixGuardAbi, functionName: "allowBranch", args: [B.collIndex, { bo: B.bo, tm: B.tm, nft: B.nft, feed: B.price, coll: B.coll }], chain }) });
console.log("AmphoraFelixGuard", guard);

const user = `0x${"3c3c".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
const wu = await as(user);
const { result: [price] } = await pub.simulateContract({ address: B.price, abi: parseAbi(["function fetchPrice() returns (uint256, bool)"]), functionName: "fetchPrice" });
const coll = parseEther("70"); // small: feUSD trades thin, so a close must be able to buy the whole debt
const debt = (coll * price) / 10n ** 18n * 100n / 145n; // ICR ≈ 1.45
await send(wu, B.coll, encodeFunctionData({ abi, functionName: "deposit" }), coll);
await send(wu, B.coll, encodeFunctionData({ abi, functionName: "approve", args: [B.bo, coll] }));
const rate = 6n * 10n ** 16n; // 6%
const fee = await pub.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictOpenTroveUpfrontFee", args: [B.collIndex, debt, rate] });
await send(wu, B.bo, encodeFunctionData({ abi: borrowerOpsAbi, functionName: "openTrove", args: [user, 0n, coll, debt, 0n, 0n, rate, (fee * 11n) / 10n + 1n, user, user, user] }));
const id = troveId(user, 0n);
console.log("trove", id.toString().slice(0, 12), "status", await pub.readContract({ address: B.tm, abi: troveManagerAbi, functionName: "getTroveStatus", args: [id] }), "ICR", (await icrOf(guard, id)).toFixed(3), "debt", Number(debt) / 1e18);

await send(wu, B.bo, encodeFunctionData({ abi: managersAbi, functionName: "setRemoveManagerWithReceiver", args: [id, guard, guard] }));
await send(wu, B.bo, encodeFunctionData({ abi: managersAbi, functionName: "setAddManager", args: [id, guard] }));
await send(wu, guard, encodeFunctionData({ abi: felixGuardAbi, functionName: "setGuard", args: [B.collIndex, id, 1500000000000000000n, 1800000000000000000n, 0n, 0n, 300] })); // 3%: the fork excludes oracle-priced AMMs, so its depth is thinner than live
const items = [{ owner: user, branch: "HYPE" as const, troveId: id.toString() }];
const r1 = await runFelixGuard({ client: pub, send: true, items, guard, key: KEY });
console.log(JSON.stringify(r1));
const i1 = await icrOf(guard, id);
console.log("after protect, ICR", i1.toFixed(3));
if (!(i1 > 1.7 && i1 < 1.9)) { console.error("FAIL protect"); process.exit(1); }

await send(wu, guard, encodeFunctionData({ abi: felixGuardAbi, functionName: "setGuard", args: [B.collIndex, id, 0n, 0n, (price * 101n) / 100n, 0n, 300] }));
const before = await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [user] });
const r2 = await runFelixGuard({ client: pub, send: true, items, guard, key: KEY });
console.log(JSON.stringify(r2));
const status = await pub.readContract({ address: B.tm, abi: troveManagerAbi, functionName: "getTroveStatus", args: [id] });
const got = (await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [user] })) - before;
console.log("trove status", status, "USDC returned", Number(got) / 1e6);
if (!(status !== 1 && got > 0n)) { console.error("FAIL stop"); process.exit(1); }
for (const t of [USDC, FELIX.feUSD, B.coll]) if ((await pub.readContract({ address: t, abi, functionName: "balanceOf", args: [guard] })) !== 0n) { console.error("FAIL guard kept a balance"); process.exit(1); }
console.log("OK: Felix trove protected to its target, then closed by a stop");
