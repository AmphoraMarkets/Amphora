import { createWalletClient, http, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import { gasGuard } from "./gasGuard";
import { privateKeyToAccount } from "viem/accounts";
import { hyperEvm } from "./chains";
import { evm, sendTransport } from "./onchain";
import { MORPHO, morphoAbi, toParams, type MorphoMarket } from "./morpho";
import { morphoMarkets } from "./morphoApi";
import { grades } from "./grades";
import { loadRisk } from "./riskdata";
import { riskCoin } from "./vaultFlags";

/**
 * Amphora's curated USDC vault (a MetaMorpho V1.1 vault on HyperEVM). The policy, applied by Amphora's keeper as
 * curator and allocator:
 *  1. Only USDC markets graded A or B on /grades, with collateral Amphora scores on Hyperliquid (or a dollar stable).
 *  2. Each collateral coin gets a quarter of its Hyperliquid bid depth within 2%, split across the markets using it,
 *     so the vault's share of a liquidation can clear near the oracle price (stable collateral: $500K per market).
 *     No market above 40% of the vault.
 *  3. Within the caps, money goes to the highest supply APY; 5% stays idle for withdrawals.
 *  4. A market that falls below B has its cap cut to zero at once (cuts need no timelock) and the money moved out.
 * New caps wait for the vault's 3-day timelock, so depositors can always see a change before it applies.
 */
export const AMPHORA_VAULT = (process.env.NEXT_PUBLIC_AMPHORA_VAULT || "") as Address | "";
export const METAMORPHO_FACTORY = "0xec051b19d654C48c357dC974376DeB6272f24e53" as Address;
export const USDC = "0xb88339CB7199b77E23DB6E890353E22632Ba630f" as Address;
const MAX_SHARE = 0.4, IDLE = 0.05, DEPTH_SHARE = 0.25, STABLE_CAP = 500_000;
/** Total of all caps while the vault is new (deposits above it are refused). 0 turns the limit off. */
export const LAUNCH_CAP_USD = Number(process.env.NEXT_PUBLIC_VAULT_LAUNCH_CAP ?? 50_000);
/** Morpho markets Amphora created (comma-separated ids), and the most the vault lends into each while new. */
export const OWN_MARKETS = (process.env.NEXT_PUBLIC_AMPHORA_MARKETS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
export const OWN_MARKET_CAP = 5_000;

const MP = "(address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)";
export const metaMorphoAbi = parseAbi([
  "function totalAssets() view returns (uint256)",
  "function supplyQueueLength() view returns (uint256)",
  "function supplyQueue(uint256) view returns (bytes32)",
  "function withdrawQueueLength() view returns (uint256)",
  "function withdrawQueue(uint256) view returns (bytes32)",
  "function config(bytes32) view returns (uint184 cap, bool enabled, uint64 removableAt)",
  "function pendingCap(bytes32) view returns (uint192 value, uint64 validAt)",
  "function timelock() view returns (uint256)",
  `function submitCap(${MP} marketParams, uint256 newSupplyCap)`,
  `function acceptCap(${MP} marketParams)`,
  "function setSupplyQueue(bytes32[] newSupplyQueue)",
  `function reallocate((${MP} marketParams, uint256 assets)[] allocations)`
]);

export type PlanRow = { market: MorphoMarket; grade: string; coin: string | null; capUsd: number; targetUsd: number; supplyApy: number; reason: string };
export type Plan = { sizeUsd: number; rows: PlanRow[]; skipped: { market: MorphoMarket; reason: string }[]; blendedApy: number; idleUsd: number };

/** Only major dollar stables count as stable collateral; newer or yield-bearing dollars need their own review. */
const stable = (s: string) => /^(USDC|USDT0|USD₮0|USDE|USDH|FEUSD)$/i.test(s);

/** The vault's target book for a given size (the live vault's size when it exists). */
export async function vaultPlan(sizeUsd = 1_000_000, asset: Address = USDC): Promise<Plan> {
  const [mk, gs, risk] = await Promise.all([morphoMarkets(), grades(), loadRisk(14)]);
  const g = new Map(gs.map((x) => [x.key, x]));
  const rows: PlanRow[] = [], skipped: Plan["skipped"] = [];
  for (const m of mk.filter((x) => x.loan.address.toLowerCase() === asset.toLowerCase() && x.collateral.symbol)) {
    const gr = g.get(`morpho:${m.id.toLowerCase()}`);
    const coin = riskCoin(m.collateral.symbol);
    // Amphora's own markets: too new to grade, so they join on depth alone, with a small fixed ceiling.
    if (OWN_MARKETS.includes(m.id.toLowerCase()) && coin) {
      const bid2 = risk.find((r) => r.coin === coin)?.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
      const cap = Math.min(bid2 * DEPTH_SHARE, OWN_MARKET_CAP);
      if (cap > 0) rows.push({ market: m, grade: "New", coin, capUsd: cap, targetUsd: 0, supplyApy: m.supplyApy, reason: `Amphora's own market: at most $${(OWN_MARKET_CAP / 1e3).toFixed(0)}K until it has a track record` });
      continue;
    }
    if (!gr) { skipped.push({ market: m, reason: "Too small to grade" }); continue; }
    if (gr.grade !== "A" && gr.grade !== "B") { skipped.push({ market: m, reason: `Grade ${gr.grade}` }); continue; }
    let cap = 0, reason = "";
    if (coin) {
      const bid2 = risk.find((r) => r.coin === coin)?.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
      cap = bid2 * DEPTH_SHARE;
      reason = `¼ of ${coin}'s $${(bid2 / 1e6).toFixed(1)}M bid depth within 2%`;
    } else if (stable(m.collateral.symbol)) { cap = STABLE_CAP; reason = "Dollar collateral: fixed $500K cap"; }
    else { skipped.push({ market: m, reason: "Collateral has no Hyperliquid book and is not a major stable" }); continue; }
    rows.push({ market: m, grade: gr.grade, coin, capUsd: cap, targetUsd: 0, supplyApy: m.supplyApy, reason });
  }
  // Launch limit: until the vault has run for a while, no coin (or stable market) may take more than 40% of
  // LAUNCH_CAP_USD, and all caps together stay under it (a MetaMorpho vault refuses deposits once every cap is full).
  const coinMax = LAUNCH_CAP_USD > 0 ? LAUNCH_CAP_USD * MAX_SHARE : Infinity;
  for (const r of rows) if (r.capUsd > coinMax) { r.capUsd = coinMax; r.reason += ` (held to $${(coinMax / 1e3).toFixed(0)}K at launch)`; }
  // One depth budget per coin: markets sharing a collateral coin split it, so total exposure stays within it.
  for (const r of rows) if (r.coin) { const n = rows.filter((x) => x.coin === r.coin).length; if (n > 1) { r.capUsd /= n; r.reason += `, split across ${n} ${r.coin} markets`; } }
  const sum = rows.reduce((a, r) => a + r.capUsd, 0);
  if (LAUNCH_CAP_USD > 0 && sum > LAUNCH_CAP_USD) for (const r of rows) r.capUsd *= LAUNCH_CAP_USD / sum;
  let left = sizeUsd * (1 - IDLE);
  for (const r of [...rows].sort((a, b) => b.supplyApy - a.supplyApy)) {
    // The cap is the on-chain limit (depth-based, independent of size); the 40% share only shapes the target.
    r.targetUsd = Math.max(0, Math.min(r.capUsd, sizeUsd * MAX_SHARE, left));
    left -= r.targetUsd;
  }
  const lent = rows.reduce((a, r) => a + r.targetUsd, 0);
  return { sizeUsd, rows: rows.sort((a, b) => b.targetUsd - a.targetUsd), skipped, blendedApy: sizeUsd > 0 ? rows.reduce((a, r) => a + r.targetUsd * r.supplyApy, 0) / sizeUsd : 0, idleUsd: sizeUsd - lent };
}

/**
 * One curator pass (every 30 minutes once the vault exists): cut caps of markets that left the policy, accept caps
 * whose timelock passed, submit caps for new eligible markets, keep the supply queue in APY order, and reallocate when
 * the book drifted more than 5% of the vault from target.
 */
export async function runCurator(opts: { client?: PublicClient; send?: boolean; vault?: Address; key?: Hex } = {}) {
  const vault = opts.vault ?? (AMPHORA_VAULT || undefined);
  const key = opts.key ?? (process.env.KEEPER_PRIVATE_KEY as Hex | undefined);
  if (!vault || !key) return { skipped: "Amphora vault not deployed" };
  const client = opts.client ?? (evm as unknown as PublicClient);
  if (opts.send) { const g = await gasGuard(client); if (g) return { skipped: g }; }
  const account = privateKeyToAccount(key);
  const wallet = createWalletClient({ account, chain: client.chain ?? hyperEvm, transport: sendTransport(client as never, { timeout: 120_000 }) });
  const actions: string[] = [];
  const write = async (functionName: "submitCap" | "acceptCap" | "setSupplyQueue" | "reallocate", args: readonly unknown[], label: string) => {
    if (!opts.send) { actions.push(`would ${label}`); return; }
    const { request } = await client.simulateContract({ account, address: vault, abi: metaMorphoAbi, functionName, args: args as never });
    const hash = await wallet.writeContract(request);
    await client.waitForTransactionReceipt({ hash });
    actions.push(label);
  };
  const total = Number(await client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "totalAssets" })) / 1e6;
  const plan = await vaultPlan(Math.max(total, 1));
  const all = await morphoMarkets();
  const byId = new Map(all.map((m) => [m.id.toLowerCase(), m]));
  const wqLen = Number(await client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "withdrawQueueLength" }));
  const wq = await Promise.all(Array.from({ length: wqLen }, (_, i) => client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "withdrawQueue", args: [BigInt(i)] })));
  const want = new Map(plan.rows.map((r) => [r.market.id.toLowerCase(), r]));
  const now = Math.floor(Date.now() / 1000);

  // 1. Markets in the vault that left the policy: cap to zero now.
  for (const id of wq) {
    const m = byId.get(id.toLowerCase());
    const cfg = await client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "config", args: [id] });
    if (m && cfg[0] > 0n && !want.has(id.toLowerCase())) await write("submitCap", [toParams(m.params), 0n], `cut cap ${m.collateral.symbol}/${m.loan.symbol} to 0`);
  }
  // 2. Caps: accept matured, submit new or larger ones (timelocked), lower immediately.
  for (const r of plan.rows) {
    const id = r.market.id as Hex;
    const [cfg, pend] = await Promise.all([
      client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "config", args: [id] }),
      client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "pendingCap", args: [id] })
    ]);
    const capUnits = BigInt(Math.floor(r.capUsd)) * 1_000_000n;
    if (pend[1] > 0n && Number(pend[1]) <= now) { await write("acceptCap", [toParams(r.market.params)], `accept cap ${r.market.collateral.symbol}`); continue; }
    const diff = Number(capUnits) - Number(cfg[0]);
    if (pend[1] === 0n && (Math.abs(diff) > Number(cfg[0]) * 0.2 + 5_000e6 || (cfg[0] === 0n && capUnits > 0n))) await write("submitCap", [toParams(r.market.params), capUnits], `${diff > 0 ? "propose" : "lower"} cap ${r.market.collateral.symbol} to $${Math.round(r.capUsd).toLocaleString("en-US")}`);
  }
  // 3. Supply queue: enabled policy markets, highest APY first.
  const enabled: Hex[] = [];
  for (const r of [...plan.rows].sort((a, b) => b.supplyApy - a.supplyApy)) {
    const cfg = await client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "config", args: [r.market.id as Hex] });
    if (cfg[1] && cfg[0] > 0n) enabled.push(r.market.id as Hex);
  }
  const sqLen = Number(await client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "supplyQueueLength" }));
  const sq = await Promise.all(Array.from({ length: sqLen }, (_, i) => client.readContract({ address: vault, abi: metaMorphoAbi, functionName: "supplyQueue", args: [BigInt(i)] })));
  if (enabled.length && enabled.join() !== sq.join()) await write("setSupplyQueue", [enabled], `supply queue → ${enabled.length} markets`);
  // 4. Reallocate when drifted: withdrawals first (lower targets), then one catch-all supply to the best market.
  const pos = await Promise.all(wq.map((id) => client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [id, vault] })));
  const st = await Promise.all(wq.map((id) => client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [id] })));
  const cur = wq.map((id, i) => { const s = st[i] as readonly bigint[]; const sh = (pos[i] as readonly bigint[])[0]; return { id, usd: Number((sh * (s[0] + 1n)) / (s[1] + 1000000n)) / 1e6 }; });
  const drift = cur.reduce((a, c) => a + Math.abs(c.usd - (want.get(c.id.toLowerCase())?.targetUsd ?? 0)), 0);
  if (enabled.length && total > 1000 && drift > total * 0.05) {
    const outs = cur.filter((c) => byId.get(c.id.toLowerCase()) && c.usd > (want.get(c.id.toLowerCase())?.targetUsd ?? 0) + 1).map((c) => ({ marketParams: toParams(byId.get(c.id.toLowerCase())!.params), assets: BigInt(Math.floor(want.get(c.id.toLowerCase())?.targetUsd ?? 0)) * 1_000_000n }));
    const ins = plan.rows.filter((r) => enabled.includes(r.market.id as Hex) && (cur.find((c) => c.id.toLowerCase() === r.market.id.toLowerCase())?.usd ?? 0) < r.targetUsd - 1);
    const last = ins.pop();
    const mid = ins.map((r) => ({ marketParams: toParams(r.market.params), assets: BigInt(Math.floor(r.targetUsd)) * 1_000_000n }));
    const tail = last ? [{ marketParams: toParams(last.market.params), assets: 2n ** 256n - 1n }] : [];
    // MetaMorpho needs every withdrawn dollar supplied again in the same call, so a pass with nowhere to put money
    // (every market already at target, the rest being the idle buffer) leaves the book as it is.
    if (tail.length) await write("reallocate", [[...outs, ...mid, ...tail]], `reallocate (${outs.length} out, ${mid.length + tail.length} in)`);
  }
  return { totalUsd: total, actions };
}

/** Morpho Blue permissionless market creation and the MetaMorpho V1.1 factory, for the curator tools page. */
export const morphoCreateAbi = parseAbi([
  `function createMarket(${MP} marketParams)`,
  "function isIrmEnabled(address irm) view returns (bool)",
  "function isLltvEnabled(uint256 lltv) view returns (bool)",
  "function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)"
]);
export const factoryAbi = parseAbi([
  "function createMetaMorpho(address initialOwner, uint256 initialTimelock, address asset, string name, string symbol, bytes32 salt) returns (address)",
  "event CreateMetaMorpho(address indexed metaMorpho, address indexed caller, address initialOwner, uint256 initialTimelock, address indexed asset, string name, string symbol, bytes32 salt)"
]);
export const vaultAdminAbi = parseAbi([
  "function setFeeRecipient(address)", "function setFee(uint256)", "function submitTimelock(uint256)", "function owner() view returns (address)", "function asset() view returns (address)", "function name() view returns (string)", "function timelock() view returns (uint256)"
]);
/** Morpho's AdaptiveCurveIrm on HyperEVM and the LLTVs Morpho governance usually enables. */
export const ADAPTIVE_IRM = "0xD4a426F010986dCad727e8dd6eed44cA4A9b7483" as Address;
export const COMMON_LLTVS = [0.385, 0.625, 0.77, 0.86, 0.915, 0.945, 0.965, 0.98];
