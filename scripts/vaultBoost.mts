// Monthly vault boost: stakers of $AMPHORA who also lend USDC in the Amphora vault get half of the vault fee earned on
// their own deposit back in USDC, up to the value of their stake. This script works out who gets what for one month
// and writes a Safe Transaction Builder batch for the HyperEVM Safe, which pays it. Nothing is sent from here.
//
//   npx tsx scripts/vaultBoost.mts                  last full month (UTC)
//   npx tsx scripts/vaultBoost.mts --month 2027-01
//   Options: --price 0.0123 (USD per $AMPHORA, else GeckoTerminal)   --stakers 0xA:5000,0xB:120 (test: fixed stake in USD)
//            --from 2026-12-02 --to 2026-12-03 (custom window)        env HYPEREVM_RPC / ELYSIUM_RPC
//
// How it is measured, day by day so a deposit or stake made on the last day earns almost nothing:
//   fee on a deposit for a day = shares held × (share price at the end − at the start) × fee / (1 − fee)
//     (the share price already has the fee taken out, so net growth × fee/(1−fee) is the fee that was charged)
//   boost = half of that, summed over the month
//   cap   = the stake's value: the average $AMPHORA staked over the month × the price at the end of it
// Output: payouts/vault-boost-<month>.json (every number, for anyone to check) and payouts/vault-boost-<month>.safe.json.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "fs";
import { createPublicClient, encodeFunctionData, formatUnits, http, parseAbi, parseAbiItem, type Address, type PublicClient } from "viem";
import { elysium, hyperEvm } from "../lib/chains";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const VAULT = "0x50938b0AFAE5D23fDdC57332bBEFE6aA366f5E6E" as Address;
const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address; // HyperEVM
const SAFE = "0x9c1eF712103BeD47CE664B228d1163B507457405" as Address; // HyperEVM Safe: vault owner and fee recipient
const DUST = 10_000n; // $0.01 in USDC units: smaller payouts are left for next month's total
const deployments = (() => { const f = "contracts/deployments/elysium.json"; return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {}; })();
const STAKING = (process.env.STAKING || deployments.AmphoraStaking?.address || "") as Address;

const hyper = createPublicClient({ chain: hyperEvm, transport: http(process.env.HYPEREVM_RPC || "https://rpc.hyperliquid.xyz/evm", { timeout: 60_000, retryCount: 4 }) }) as PublicClient;
const ely = createPublicClient({ chain: elysium, transport: http(process.env.ELYSIUM_RPC || undefined, { timeout: 60_000, retryCount: 4 }) }) as PublicClient;
const vaultAbi = parseAbi(["function balanceOf(address) view returns (uint256)", "function convertToAssets(uint256) view returns (uint256)", "function fee() view returns (uint96)", "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)", "function maxWithdraw(address) view returns (uint256)"]);
const stakingAbi = parseAbi(["function assetsOf(address) view returns (uint256)", "function TOKEN() view returns (address)"]);
const erc20 = parseAbi(["function decimals() view returns (uint8)", "function transfer(address,uint256) returns (bool)"]);

// Window: a calendar month in UTC, or --from/--to.
const now = new Date();
const month = arg("--month") ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
const from = arg("--from") ? Date.parse(arg("--from")! + "T00:00:00Z") : Date.parse(month + "-01T00:00:00Z");
const to = arg("--to") ? Date.parse(arg("--to")! + "T00:00:00Z") : Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1);
const end = Math.min(to, Date.now() - 60_000);
if (end <= from) throw new Error("The window has not started yet");
const label = arg("--from") || arg("--to") ? `${new Date(from).toISOString().slice(0, 10)}_${new Date(end).toISOString().slice(0, 10)}` : month;
const days: number[] = []; for (let t = from; t < end; t += 86_400_000) days.push(t); days.push(end);

/** The last block at or before a time, by binary search on block timestamps. */
async function blockAt(c: PublicClient, ms: number, cache: Map<number, bigint>) {
  if (cache.has(ms)) return cache.get(ms)!;
  const target = BigInt(Math.floor(ms / 1000));
  let hi = await c.getBlockNumber(); let lo = 1n;
  if ((await c.getBlock({ blockNumber: hi })).timestamp <= target) { cache.set(ms, hi); return hi; }
  while (lo < hi) { const mid = (lo + hi + 1n) / 2n; if ((await c.getBlock({ blockNumber: mid })).timestamp <= target) lo = mid; else hi = mid - 1n; }
  cache.set(ms, lo); return lo;
}
const hb = new Map<number, bigint>(), eb = new Map<number, bigint>();

// Stakers and their stake: from the staking contract, or --stakers for a test.
type Staker = { address: Address; avgStake: number; stakeUsd: number };
let stakers: Staker[] = [];
let price = Number(arg("--price") ?? NaN);
if (arg("--stakers")) {
  stakers = arg("--stakers")!.split(",").map((p) => { const [a, usd] = p.split(":"); return { address: a as Address, avgStake: Number(usd), stakeUsd: Number(usd) }; });
} else {
  if (!STAKING) throw new Error("No staking contract yet: set STAKING or deploy it (contracts/scripts/deployStaking.js)");
  const token = await ely.readContract({ address: STAKING, abi: stakingAbi, functionName: "TOKEN" });
  const dec = Number(await ely.readContract({ address: token, abi: erc20, functionName: "decimals" }));
  if (!Number.isFinite(price)) {
    const j = await (await fetch(`https://api.geckoterminal.com/api/v2/networks/elysium/tokens/${token}`, { headers: { accept: "application/json" } })).json();
    price = Number(j?.data?.attributes?.price_usd);
    if (!Number.isFinite(price) || price <= 0) throw new Error("No $AMPHORA price from GeckoTerminal: pass --price");
  }
  const startBlock = BigInt(deployments.AmphoraStaking?.block ?? 15_500_000);
  const endBlock = await blockAt(ely, end, eb);
  const logs = await ely.getLogs({ address: STAKING, event: parseAbiItem("event Staked(address indexed user, uint256 assets, uint256 shares)"), fromBlock: startBlock, toBlock: endBlock });
  const users = [...new Set(logs.map((l) => l.args.user!.toLowerCase()))] as Address[];
  for (const u of users) {
    let sum = 0;
    for (let i = 0; i < days.length - 1; i++) {
      const b = await blockAt(ely, days[i + 1], eb);
      sum += Number(formatUnits(await ely.readContract({ address: STAKING, abi: stakingAbi, functionName: "assetsOf", args: [u], blockNumber: b }), dec));
    }
    const avg = sum / (days.length - 1);
    stakers.push({ address: u, avgStake: avg, stakeUsd: avg * price });
  }
}

// The vault fee each staker paid on their own deposit, day by day.
const fee = Number(await hyper.readContract({ address: VAULT, abi: vaultAbi, functionName: "fee" })) / 1e18;
const ONE = 10n ** 18n; // vault shares have 18 decimals
const pps: (bigint | null)[] = []; // null: the vault did not exist yet at that time
for (const d of days) pps.push(await hyper.readContract({ address: VAULT, abi: vaultAbi, functionName: "convertToAssets", args: [ONE], blockNumber: await blockAt(hyper, d, hb) }).catch(() => null));
const rows = [];
for (const s of stakers) {
  let feeUsdc = 0;
  for (let i = 0; i < days.length - 1; i++) {
    const p0 = pps[i], p1 = pps[i + 1];
    if (p0 == null || p1 == null) continue;
    const shares = await hyper.readContract({ address: VAULT, abi: vaultAbi, functionName: "balanceOf", args: [s.address], blockNumber: await blockAt(hyper, days[i], hb) });
    const growth = Number(shares) * Number(p1 - p0) / 1e18 / 1e6; // USDC earned net of fee that day
    if (growth > 0) feeUsdc += growth * fee / (1 - fee);
  }
  const boost = feeUsdc / 2;
  const pay = Math.min(boost, s.stakeUsd);
  rows.push({ address: s.address, avgStake: s.avgStake, stakeUsd: +s.stakeUsd.toFixed(2), feePaidUsdc: +feeUsdc.toFixed(6), boostUsdc: +boost.toFixed(6), capped: boost > s.stakeUsd, payUsdc: Math.floor(pay * 1e6) / 1e6 });
}
const pay = rows.filter((r) => BigInt(Math.round(r.payUsdc * 1e6)) >= DUST);
const total = pay.reduce((a, r) => a + BigInt(Math.round(r.payUsdc * 1e6)), 0n);

// What the Safe can pay from: its fee shares in the vault.
const available = await hyper.readContract({ address: VAULT, abi: vaultAbi, functionName: "maxWithdraw", args: [SAFE] });
const report = {
  window: { label, from: new Date(from).toISOString(), to: new Date(end).toISOString(), days: days.length - 1 },
  vault: VAULT, fee, sharePrice: { start: Number(pps.find((p) => p != null) ?? 0n) / 1e6, end: Number(pps[pps.length - 1] ?? 0n) / 1e6 },
  tokenPriceUsd: Number.isFinite(price) ? price : null, stakers: rows.length, paid: pay.length,
  totalUsdc: Number(total) / 1e6, safeCanWithdrawUsdc: Number(available) / 1e6, rows
};
mkdirSync("payouts", { recursive: true });
writeFileSync(`payouts/vault-boost-${label}.json`, JSON.stringify(report, null, 2));

// Safe batch: take the total out of the fee shares, then one USDC transfer per staker.
if (total > 0n) {
  const txs = [
    { to: VAULT, value: "0", data: encodeFunctionData({ abi: vaultAbi, functionName: "withdraw", args: [total, SAFE, SAFE] }), contractMethod: null, contractInputsValues: null },
    ...pay.map((r) => ({ to: USDC, value: "0", data: encodeFunctionData({ abi: erc20, functionName: "transfer", args: [r.address, BigInt(Math.round(r.payUsdc * 1e6))] }), contractMethod: null, contractInputsValues: null }))
  ];
  writeFileSync(`payouts/vault-boost-${label}.safe.json`, JSON.stringify({ version: "1.0", chainId: "999", createdAt: Date.now(), meta: { name: `Amphora vault boost ${label}`, description: `${pay.length} stakers, ${formatUnits(total, 6)} USDC`, txBuilderVersion: "1.16.5", createdFromSafeAddress: SAFE }, transactions: txs }, null, 2));
}

console.log(`Vault boost ${label}: ${rows.length} stakers, ${pay.length} paid, ${formatUnits(total, 6)} USDC (fee ${fee * 100}%, share price ${report.sharePrice.start} → ${report.sharePrice.end})`);
for (const r of rows) console.log(`  ${r.address}  fee ${r.feePaidUsdc}  boost ${r.boostUsdc}  cap $${r.stakeUsd}  → pay ${r.payUsdc}${r.capped ? " (capped)" : ""}`);
if (total > available) console.log(`! The Safe can withdraw only ${formatUnits(available, 6)} USDC of fee shares: top it up before running the batch.`);
console.log(`Report: payouts/vault-boost-${label}.json${total > 0n ? `\nSafe batch (HyperEVM, Transaction Builder): payouts/vault-boost-${label}.safe.json` : ""}`);
