/**
 * Load test for the HyperLend/HypurrFi guard keeper: registers N wallets with an active guard on a fork, then times one
 * keeper pass (simulate only) with a realistic RPC round trip added to every request.
 *
 *   npx hardhat node --fork https://rpc.hyperliquid.xyz/evm      (in contracts/, another terminal)
 *   N=300 RTT_MS=80 npx tsx scripts/loadKeepers.mts
 *
 * Production budget: the 5-minute job has 120 s for everything, so one keeper pass should stay well under 30 s.
 */
import { readFileSync } from "fs";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, type Address, type Hex, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { runAaveGuard } from "../lib/aaveGuard";
import { AAVE_MARKETS, aaveGuardAbi } from "../lib/aave";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const N = Number(process.env.N ?? 300), RTT = Number(process.env.RTT_MS ?? 80);
const chain = { id: 31337, name: "fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" as Address } } } as const;
const fast = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000 }) }) as unknown as PublicClient;
let calls = 0;
const slowFetch: typeof fetch = async (i, init) => { calls++; await new Promise((r) => setTimeout(r, RTT)); return fetch(i, init); };
const slow = createPublicClient({ chain, transport: http(RPC, { timeout: 180_000, fetchFn: slowFetch }) }) as unknown as PublicClient;
const test = createTestClient({ chain, mode: "hardhat", transport: http(RPC) });
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcab5c86f8b7d2ff80" as Hex;
const keeper = privateKeyToAccount(KEY);
const ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5" as Address;
const WHYPE = "0x5555555555555555555555555555555555555555" as Address, USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
const HL = AAVE_MARKETS.hyperlend;

await test.setBalance({ address: keeper.address, value: parseEther("10") });
const art = JSON.parse(readFileSync("contracts/out/src/AmphoraAaveGuard.sol/AmphoraAaveGuard.json", "utf8"));
const kw = createWalletClient({ chain, transport: http(RPC), account: keeper });
const guard = (await fast.waitForTransactionReceipt({ hash: await kw.deployContract({ abi: art.abi, bytecode: art.bytecode, args: [ROUTER, keeper.address], chain }) })).contractAddress!;
await fast.waitForTransactionReceipt({ hash: await kw.writeContract({ address: guard, abi: aaveGuardAbi.concat(parseAbi(["function allowPool(address,address)"])), functionName: "allowPool", args: [HL.pool, HL.dataProvider], chain }) });

// N wallets, each with an active guard (healthy: no loan), registered the way the app registers them.
const users: Address[] = [];
const data = encodeFunctionData({ abi: aaveGuardAbi, functionName: "setGuard", args: [HL.pool, WHYPE, USDC, 1350000000000000000n, 1600000000000000000n, 0n, 0n, 100] });
for (let i = 0; i < N; i++) {
  const u = `0x${"10ad".padEnd(32, "0")}${i.toString(16).padStart(8, "0")}` as Address;
  await test.setBalance({ address: u, value: parseEther("1") });
  await test.impersonateAccount({ address: u });
  await createWalletClient({ chain, transport: http(RPC), account: u }).sendTransaction({ to: guard, data, chain });
  users.push(u);
}
await test.mine({ blocks: 1 });
const items = users.map((user) => ({ user, lender: "hyperlend", coll: WHYPE, debt: USDC }));
// Warm the fork's cache with every wallet: a cold fork fetches each slot from the upstream RPC, which measures the
// public endpoint, not the keeper. The timed pass below then sees only the simulated round trips and our own work.
await runAaveGuard({ client: fast, send: false, items, guard, key: KEY });

const t = Date.now();
const r = await runAaveGuard({ client: slow, send: false, items, guard, key: KEY });
const s = (Date.now() - t) / 1000;
const checked = "results" in r ? r.watched : 0;
console.log(`guard pass: ${N} wallets, ${RTT} ms RTT → ${s.toFixed(1)} s, ${calls} RPC requests, ${checked} watched, ${"results" in r ? r.results.length : 0} actions/errors`);
console.log(s < 30 ? "PASS: under 30 s" : "SLOW: over the 30 s budget");
process.exit(s < 30 ? 0 : 1);
