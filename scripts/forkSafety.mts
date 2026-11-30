/**
 * Launch-safety checks on a fork: the emergency stop, the guarded-launch limit and the contract role watcher.
 *   npx hardhat node --fork https://rpc.hyperliquid.xyz/evm   (in contracts/)
 *   npx tsx scripts/forkSafety.mts
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
process.env.NEXT_PUBLIC_HYPEREVM_RPC = RPC; // the app's default client (role watcher) reads the fork
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
process.env.KEEPER_PRIVATE_KEY = KEY;
const fail = (m: string) => { console.error(`FAIL ${m}`); process.exit(1); };

const chain = { id: 31337, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const keeper = privateKeyToAccount(KEY);
const kw = createWalletClient({ chain, transport: http(RPC), account: keeper });
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
const WHYPE = "0x5555555555555555555555555555555555555555" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
// The fork clock can trail the chain; step it forward so interest accrual never sees time go backwards.
await test.increaseTime({ seconds: 300 }); await test.mine({ blocks: 1 });
await test.setBalance({ address: keeper.address, value: parseEther("10") });

// 1. Emergency stop from the environment.
process.env.KEEPERS_PAUSED = "1";
const { pauseState } = await import("../lib/killSwitch");
if (!(await pauseState()).paused) fail("KEEPERS_PAUSED=1 should pause keepers");
delete process.env.KEEPERS_PAUSED;
if ((await pauseState()).paused) fail("keepers should run without the stop");
console.log("ok: emergency stop");

// 2. Guarded launch: a real HyperLend loan that is due for auto-protect is left alone above the limit.
process.env.KEEPER_MAX_USD = "100";
const { runAaveGuard } = await import("../lib/aaveGuard");
const { AAVE_MARKETS, aaveGuardAbi, reserveTokensAbi } = await import("../lib/aave");
const HL = AAVE_MARKETS.hyperlend;
const abi = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)", "function supply(address,uint256,address,uint16)", "function borrow(address,uint256,uint256,uint16,address)", "function getUserAccountData(address) view returns (uint256,uint256,uint256,uint256,uint256,uint256)"]);
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraAaveGuard.sol/AmphoraAaveGuard.json", "utf8"));
const guard = (await pub.waitForTransactionReceipt({ hash: await kw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [ROUTER, keeper.address], chain }) })).contractAddress!;
await pub.waitForTransactionReceipt({ hash: await kw.writeContract({ address: guard, abi: aaveGuardAbi.concat(parseAbi(["function allowPool(address,address)"])), functionName: "allowPool", args: [HL.pool, HL.dataProvider], chain }) });
const user = `0x${"5afe".padEnd(32, "0")}${Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")}` as Address;
await test.setBalance({ address: user, value: parseEther("1000") }); await test.impersonateAccount({ address: user });
const wu = createWalletClient({ chain, transport: http(RPC), account: user });
const send = async (to: Address, data: Hex, value = 0n) => { const r = await pub.waitForTransactionReceipt({ hash: await wu.sendTransaction({ to, data, value, chain }) }); if (r.status !== "success") fail(`tx to ${to}`); };
await send(WHYPE, encodeFunctionData({ abi, functionName: "deposit" }), parseEther("200"));
await send(WHYPE, encodeFunctionData({ abi, functionName: "approve", args: [HL.pool, parseEther("200")] }));
await send(HL.pool, encodeFunctionData({ abi, functionName: "supply", args: [WHYPE, parseEther("200"), user, 0] }));
const acct = await pub.readContract({ address: HL.pool, abi, functionName: "getUserAccountData", args: [user] });
await send(HL.pool, encodeFunctionData({ abi, functionName: "borrow", args: [USDC, BigInt(Math.floor(((Number(acct[0]) / 1e8) * (Number(acct[3]) / 1e4) / 1.3) * 1e6)), 2n, 0, user] }));
const [aW] = await pub.readContract({ address: HL.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [WHYPE] });
await send(aW, encodeFunctionData({ abi, functionName: "approve", args: [guard, 2n ** 256n - 1n] }));
await send(guard, encodeFunctionData({ abi: aaveGuardAbi, functionName: "setGuard", args: [HL.pool, WHYPE, USDC, 1350000000000000000n, 1600000000000000000n, 0n, 0n, 100] }));
const r = await runAaveGuard({ client: pub, send: true, items: [{ user, lender: "hyperlend", coll: WHYPE, debt: USDC }], guard, key: KEY });
const res = "results" in r ? r.results : [];
if (!res.some((x) => x.action === "limit" && /launch limit of \$100/.test(x.status))) fail(`expected the launch limit to skip the loan, got ${JSON.stringify(res)}`);
const hfAfter = Number((await pub.readContract({ address: HL.pool, abi, functionName: "getUserAccountData", args: [user] }))[5]) / 1e18;
if (hfAfter > 1.35) fail("the loan should be untouched");
console.log("ok: guarded launch left a $%s loan alone", Math.round(Number(acct[0]) / 1e8 / 1.3 * (Number(acct[3]) / 1e4)));

// 2b. Canary phase: with a wallet list set, the same loan is skipped because its wallet is not on the list.
delete process.env.KEEPER_MAX_USD;
process.env.KEEPER_CANARY = "0x000000000000000000000000000000000000c0de";
const { resetLaunchMemo } = await import("../lib/killSwitch");
resetLaunchMemo();
const rc = await runAaveGuard({ client: pub, send: true, items: [{ user, lender: "hyperlend", coll: WHYPE, debt: USDC }], guard, key: KEY });
if (!("results" in rc) || !rc.results.some((x) => /canary phase/.test(x.status))) fail(`expected the canary list to skip the wallet, got ${JSON.stringify(rc)}`);
console.log("ok: canary phase skipped a wallet that is not on the list");
delete process.env.KEEPER_CANARY; resetLaunchMemo();

// 2c. "Your automations" reads the guard back from the chain, with the call that turns it off.
const { automationsOf } = await import("../lib/automations");
const autos = await automationsOf(user, { aaveGuard: guard });
if (autos.length !== 1 || autos[0].kind !== "Loan guard" || !/protect at health 1\.35 → 1\.60/.test(autos[0].detail) || autos[0].off[0].fn !== "cancel") fail(`automations: ${JSON.stringify(autos)}`);
await send(guard, encodeFunctionData({ abi: aaveGuardAbi, functionName: "cancel", args: [autos[0].off[0].args[0] as Hex] }));
if ((await automationsOf(user, { aaveGuard: guard })).length !== 0) fail("the guard should be gone after Turn off");
console.log("ok: Your automations lists the guard and its off switch works");

// 3. Role watcher: baseline, then an unexpected keeper change is flagged.
process.env.NEXT_PUBLIC_AAVE_GUARD = guard;
const { checkRoles } = await import("../lib/contractWatch");
const before = await checkRoles();
if (!before.length || !before.every((c) => c.ok)) fail(`watcher should be green at first: ${JSON.stringify(before)}`);
await pub.waitForTransactionReceipt({ hash: await kw.writeContract({ address: guard, abi: parseAbi(["function setKeeper(address)"]), functionName: "setKeeper", args: ["0x000000000000000000000000000000000000dEaD"], chain }) });
const after = await checkRoles();
if (after[0]?.ok !== false || !/keeper is 0x0000…dead, expected/i.test(after[0].detail)) fail(`watcher should flag the keeper change: ${JSON.stringify(after)}`);
console.log("ok: role watcher flagged", after[0].detail);
console.log("OK: emergency stop, guarded launch, canary list and role watcher");
process.exit(0);
