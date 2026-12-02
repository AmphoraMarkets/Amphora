import type { Address, Hex } from "viem";
import { parseAbi } from "viem";
import { MORPHO, morphoAbi, oracleAbi, sharesToAssets, toParams, vaultAbi, type MorphoMarket, type MorphoPosition, type MorphoToken, type MorphoVault, type VaultAlloc, type VaultPosition } from "./morpho";
import { evm } from "./onchain";
import { llamaVaultApy, loadLenderData } from "./rates";
import snapshot from "./morphoSnapshot.json";

/**
 * Morpho on HyperEVM, read entirely on-chain: market lists from the bundled snapshot and vault allocations, rates,
 * liquidity, vault APYs and positions from the contracts. No dependency on Morpho's retiring GraphQL API.
 */
const TTL = 5 * 60_000;
const YEAR = 365 * 24 * 3600;
const irmAbi = parseAbi([
  "function borrowRateView((address loanToken, address collateralToken, address oracle, address irm, uint256 lltv) marketParams, (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee) market) view returns (uint256)"
]);

type T = { symbol: string; address: Address; decimals: number };
type MetaMarket = { id: Hex; lltv: string; irm: Address; oracle: Address; loan: T; collateral: T };
type MetaVault = { address: Address; symbol: string; name: string; curator: string; asset: T; apy?: number };

let midsMemo: { at: number; v: Record<string, number> } | null = null;
async function mids() {
  if (midsMemo && Date.now() - midsMemo.at < 60_000) return midsMemo.v;
  try {
    const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }), cache: "no-store" });
    const j = (await r.json()) as Record<string, string>;
    midsMemo = { at: Date.now(), v: Object.fromEntries(Object.entries(j).map(([k, v]) => [k, Number(v)])) };
  } catch { midsMemo = { at: Date.now(), v: midsMemo?.v ?? {} }; }
  return midsMemo.v;
}
function usdPrice(symbol: string, m: Record<string, number>) {
  const s = symbol.toUpperCase();
  if (/USD/.test(s)) return 1;
  if (/HYPE/.test(s)) return m.HYPE ?? 0;
  if (/BTC/.test(s)) return m.BTC ?? 0;
  if (/ETH/.test(s)) return m.ETH ?? 0;
  return m[s] ?? 0;
}
const withPx = (t: T, m: Record<string, number>): MorphoToken => ({ ...t, priceUsd: usdPrice(t.symbol, m) });

let metaMemo: { at: number; markets: MetaMarket[]; vaults: MetaVault[] } | null = null;
const queueAbi = parseAbi(["function withdrawQueueLength() view returns (uint256)", "function withdrawQueue(uint256) view returns (bytes32)", "function fee() view returns (uint96)"]);
const v2Abi = parseAbi(["function adaptersLength() view returns (uint256)", "function adapters(uint256) view returns (address)", "function performanceFee() view returns (uint96)", "function marketIdsLength() view returns (uint256)", "function marketIds(uint256) view returns (bytes32)"]);
const balAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const paramsAbi = parseAbi(["function idToMarketParams(bytes32 id) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)"]);
const tokAbi = parseAbi(["function symbol() view returns (string)", "function decimals() view returns (uint8)"]);

/** Markets each MetaMorpho vault allocates to, read from its withdraw queue on-chain. */
async function vaultQueues(vaults: MetaVault[]): Promise<Map<string, Hex[]>> {
  const lens = await evm.multicall({ allowFailure: true, contracts: vaults.map((v) => ({ address: v.address, abi: queueAbi, functionName: "withdrawQueueLength" as const })) });
  const calls: { v: string; i: number }[] = [];
  vaults.forEach((v, k) => { if (lens[k].status === "success") for (let i = 0; i < Math.min(30, Number(lens[k].result)); i++) calls.push({ v: v.address, i }); });
  const ids = await evm.multicall({ allowFailure: true, contracts: calls.map((c) => ({ address: c.v as Address, abi: queueAbi, functionName: "withdrawQueue" as const, args: [BigInt(c.i)] as const })) });
  const out = new Map<string, Hex[]>();
  calls.forEach((c, k) => { if (ids[k].status === "success") out.set(c.v.toLowerCase(), [...(out.get(c.v.toLowerCase()) ?? []), ids[k].result as Hex]); });
  return out;
}

/**
 * Market and vault lists without Morpho's GraphQL API (retiring Jan 2027): vaults come from the bundled list,
 * markets from that list plus every market those vaults allocate to, with params and token metadata read on-chain.
 */
/**
 * Morpho Vault V2: money flows through adapters. Market-V1 adapters hold supply positions in Morpho Blue markets
 * themselves, so the adapter (not the vault) is the supplier to read. Returns vault → [{ holder, ids }].
 */
async function v2Holders(vaults: MetaVault[]): Promise<Map<string, { holder: Address; ids: Hex[] }[]>> {
  const out = new Map<string, { holder: Address; ids: Hex[] }[]>();
  if (!vaults.length) return out;
  const lens = await evm.multicall({ allowFailure: true, contracts: vaults.map((v) => ({ address: v.address, abi: v2Abi, functionName: "adaptersLength" as const })) });
  const ac: { v: MetaVault; i: number }[] = [];
  vaults.forEach((v, k) => { if (lens[k].status === "success") for (let i = 0; i < Math.min(10, Number(lens[k].result)); i++) ac.push({ v, i }); });
  const ads = await evm.multicall({ allowFailure: true, contracts: ac.map((c) => ({ address: c.v.address, abi: v2Abi, functionName: "adapters" as const, args: [BigInt(c.i)] as const })) });
  const adapters = ac.map((c, k) => ({ v: c.v, a: ads[k].status === "success" ? (ads[k].result as Address) : null })).filter((x) => x.a);
  const ml = await evm.multicall({ allowFailure: true, contracts: adapters.map((x) => ({ address: x.a!, abi: v2Abi, functionName: "marketIdsLength" as const })) });
  const mc: { k: number; j: number }[] = [];
  adapters.forEach((_, k) => { if (ml[k].status === "success") for (let j = 0; j < Math.min(30, Number(ml[k].result)); j++) mc.push({ k, j }); });
  const ids = await evm.multicall({ allowFailure: true, contracts: mc.map((c) => ({ address: adapters[c.k].a!, abi: v2Abi, functionName: "marketIds" as const, args: [BigInt(c.j)] as const })) });
  const per = new Map<number, Hex[]>();
  mc.forEach((c, k) => { if (ids[k].status === "success") per.set(c.k, [...(per.get(c.k) ?? []), ids[k].result as Hex]); });
  adapters.forEach((x, k) => {
    const key = x.v.address.toLowerCase();
    if (per.get(k)?.length) out.set(key, [...(out.get(key) ?? []), { holder: x.a!, ids: per.get(k)! }]);
  });
  return out;
}

async function meta() {
  if (metaMemo && Date.now() - metaMemo.at < 30 * 60_000) return metaMemo;
  const markets = new Map<string, MetaMarket>((snapshot.markets as MetaMarket[]).map((m) => [m.id, m]));
  const vaults = (snapshot.vaults as MetaVault[]).slice();
  // Amphora's own vault is not in the bundled list until the next snapshot refresh.
  const amp = (process.env.NEXT_PUBLIC_AMPHORA_VAULT || "") as Address | "";
  if (amp && !vaults.some((v) => v.address.toLowerCase() === amp.toLowerCase())) vaults.push({ address: amp, symbol: "amUSDC", name: "Amphora USDC", curator: "Amphora", asset: { symbol: "USDC", address: "0xb88339CB7199b77E23DB6E890353E22632Ba630f", decimals: 6 } as T });
  try {
    const queues = await vaultQueues(vaults);
    const v2 = await v2Holders(vaults.filter((v) => !queues.has(v.address.toLowerCase()))).catch(() => new Map<string, { holder: Address; ids: Hex[] }[]>());
    // Markets Amphora created itself are read from the chain even before any vault lists them.
    const own = (process.env.NEXT_PUBLIC_AMPHORA_MARKETS || "").split(",").map((x) => x.trim()).filter(Boolean) as Hex[];
    const unknown = [...new Set([...queues.values()].flat().concat([...v2.values()].flat().flatMap((h) => h.ids), own))].filter((id) => !markets.has(id));
    const params = await evm.multicall({ allowFailure: true, contracts: unknown.map((id) => ({ address: MORPHO, abi: paramsAbi, functionName: "idToMarketParams" as const, args: [id] as const })) });
    const fresh = unknown.map((id, i) => ({ id, p: params[i].status === "success" ? (params[i].result as readonly [Address, Address, Address, Address, bigint]) : null }))
      .filter((x) => x.p && x.p[1] !== "0x0000000000000000000000000000000000000000" && x.p[4] > 0n);
    const toks = [...new Set(fresh.flatMap((x) => [x.p![0], x.p![1]]))];
    const meta = await evm.multicall({ allowFailure: true, contracts: toks.flatMap((t) => [{ address: t, abi: tokAbi, functionName: "symbol" as const }, { address: t, abi: tokAbi, functionName: "decimals" as const }]) });
    const tok = new Map(toks.map((t, i) => [t, { address: t, symbol: meta[2 * i].status === "success" ? String(meta[2 * i].result) : "?", decimals: meta[2 * i + 1].status === "success" ? Number(meta[2 * i + 1].result) : 18 }]));
    for (const x of fresh) markets.set(x.id, { id: x.id, lltv: x.p![4].toString(), irm: x.p![3], oracle: x.p![2], loan: tok.get(x.p![0])!, collateral: tok.get(x.p![1])! });
    queuesMemo = queues;
    const hm = new Map<string, { holder: Address; ids: Hex[] }[]>();
    for (const [v, ids] of queues) hm.set(v, [{ holder: v as Address, ids }]);
    for (const [v, h] of v2) hm.set(v, h);
    holdersMemo = hm;
    v2Memo = new Set(v2.keys());
  } catch { /* the bundled list still works */ }
  metaMemo = { at: Date.now(), markets: [...markets.values()], vaults };
  return metaMemo;
}
let queuesMemo: Map<string, Hex[]> = new Map();
/** Vault → the addresses that supply to Morpho markets on its behalf (the vault itself for V1, adapters for V2). */
let holdersMemo: Map<string, { holder: Address; ids: Hex[] }[]> = new Map();
let v2Memo: Set<string> = new Set();

let mMemo: { at: number; v: MorphoMarket[] } | null = null;
/** Morpho Blue markets on HyperEVM with live on-chain liquidity and borrow APY. */
export async function morphoMarkets(): Promise<MorphoMarket[]> {
  if (mMemo && Date.now() - mMemo.at < TTL) return mMemo.v;
  const [{ markets }, px] = await Promise.all([meta(), mids()]);
  const states = await evm.multicall({ allowFailure: true, contracts: markets.map((m) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [m.id] as const })) });
  const rates = await evm.multicall({
    allowFailure: true,
    contracts: markets.map((m, i) => {
      const s = states[i].status === "success" ? (states[i].result as readonly bigint[]) : [0n, 0n, 0n, 0n, 0n, 0n];
      return { address: m.irm, abi: irmAbi, functionName: "borrowRateView" as const, args: [toParams({ loanToken: m.loan.address, collateralToken: m.collateral.address, oracle: m.oracle, irm: m.irm, lltv: m.lltv }), { totalSupplyAssets: s[0], totalSupplyShares: s[1], totalBorrowAssets: s[2], totalBorrowShares: s[3], lastUpdate: s[4], fee: s[5] }] as const };
    })
  });
  const v: MorphoMarket[] = [];
  markets.forEach((m, i) => {
    if (states[i].status !== "success" || rates[i].status !== "success") return;
    const s = states[i].result as readonly bigint[];
    const perSec = Number(rates[i].result as bigint) / 1e18;
    const borrowApy = (Math.exp(perSec * YEAR) - 1) * 100;
    const util = s[0] > 0n ? Number(s[2]) / Number(s[0]) : 0;
    const fee = Number(s[5]) / 1e18;
    const loan = withPx(m.loan, px);
    const liquidity = Number(s[0] - s[2]) / 10 ** m.loan.decimals;
    if (borrowApy > 500) return;
    v.push({
      id: m.id, lltv: Number(BigInt(m.lltv)) / 1e18, borrowApy, supplyApy: borrowApy * util * (1 - fee), liquidityUsd: liquidity * loan.priceUsd,
      loan, collateral: withPx(m.collateral, px),
      params: { loanToken: m.loan.address, collateralToken: m.collateral.address, oracle: m.oracle, irm: m.irm, lltv: m.lltv }
    });
  });
  mMemo = { at: Date.now(), v };
  return v;
}

type RawAlloc = Omit<VaultAlloc, "usd" | "share" | "liquidUsd"> & { assets: number; liquid: number };
type V1Info = { apy: number; fee: number; liquidShare: number; alloc: RawAlloc[] };

/**
 * For each MetaMorpho V1 vault: allocation-weighted supply APY minus the performance fee, how much of it could be
 * withdrawn now (per market: the smaller of the vault's supply and the market's free liquidity), and the allocation.
 */
async function v1VaultInfo(vaults: MetaVault[]): Promise<Map<string, V1Info>> {
  const mk = new Map((await morphoMarkets()).map((m) => [m.id, m]));
  const out = new Map<string, V1Info>();
  const pairs = vaults.flatMap((v) => (holdersMemo.get(v.address.toLowerCase()) ?? []).flatMap((h) => h.ids.map((id) => ({ v, id, holder: h.holder }))));
  if (!pairs.length) return out;
  const isV2 = (v: MetaVault) => v2Memo.has(v.address.toLowerCase());
  const [pos, st, fees, idle] = await Promise.all([
    evm.multicall({ allowFailure: true, contracts: pairs.map((x) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [x.id, x.holder] as const })) }),
    evm.multicall({ allowFailure: true, contracts: pairs.map((x) => ({ address: MORPHO, abi: morphoAbi, functionName: "market" as const, args: [x.id] as const })) }),
    evm.multicall({ allowFailure: true, contracts: vaults.map((v) => (isV2(v) ? { address: v.address, abi: v2Abi, functionName: "performanceFee" as const } : { address: v.address, abi: queueAbi, functionName: "fee" as const })) }),
    // V2 vaults keep idle cash in the vault itself.
    evm.multicall({ allowFailure: true, contracts: vaults.map((v) => ({ address: v.asset.address, abi: balAbi, functionName: "balanceOf" as const, args: [v.address] as const })) })
  ]);
  const acc = new Map<string, { w: number; y: number; liq: number; alloc: V1Info["alloc"] }>();
  pairs.forEach((x, i) => {
    if (pos[i].status !== "success" || st[i].status !== "success") return;
    const shares = (pos[i].result as readonly bigint[])[0], s = st[i].result as readonly bigint[];
    const assets = Number(shares) * (Number(s[0]) + 1) / (Number(s[1]) + 1e6);
    const m = mk.get(x.id);
    if (assets <= 0) return;
    const free = Math.max(0, Number(s[0]) - Number(s[2]));
    const liquid = Math.min(assets, free);
    const k = x.v.address.toLowerCase(), cur = acc.get(k) ?? { w: 0, y: 0, liq: 0, alloc: [] };
    cur.w += assets; cur.y += assets * (m?.supplyApy ?? 0); cur.liq += liquid;
    cur.alloc.push({ marketId: x.id, collateral: m ? (m.collateral.symbol || "idle") : "other market", lltv: m?.lltv ?? 0, oracle: (m?.params.oracle ?? "0x0000000000000000000000000000000000000000") as Address, supplyApy: m?.supplyApy ?? 0, utilization: Number(s[0]) > 0 ? Number(s[2]) / Number(s[0]) : 0, assets, liquid });
    acc.set(k, cur);
  });
  vaults.forEach((v, i) => {
    const k = v.address.toLowerCase();
    if (isV2(v) && idle[i].status === "success" && (idle[i].result as bigint) > 0n) {
      const amt = Number(idle[i].result as bigint), cur = acc.get(k) ?? { w: 0, y: 0, liq: 0, alloc: [] };
      cur.w += amt; cur.liq += amt;
      cur.alloc.push({ marketId: "0x0000000000000000000000000000000000000000000000000000000000000000", collateral: "idle", lltv: 0, oracle: "0x0000000000000000000000000000000000000000", supplyApy: 0, utilization: 0, assets: amt, liquid: amt });
      acc.set(k, cur);
    }
    const a = acc.get(k);
    if (!a || a.w <= 0) return;
    const fee = fees[i].status === "success" ? Number(fees[i].result as bigint) / 1e18 : 0;
    out.set(v.address.toLowerCase(), { apy: (a.y / a.w) * (1 - fee), fee, liquidShare: a.liq / a.w, alloc: a.alloc.sort((p, q) => q.assets - p.assets) });
  });
  return out;
}

let vMemo: { at: number; v: MorphoVault[] } | null = null;
/** Curated MetaMorpho vaults on HyperEVM (Felix, Gauntlet, MEV Capital) with TVL read on-chain. */
export async function morphoVaults(): Promise<MorphoVault[]> {
  if (vMemo && Date.now() - vMemo.at < TTL) return vMemo.v;
  const [{ vaults }, px, rows] = await Promise.all([meta(), mids(), loadLenderData().catch(() => [])]);
  const totals = await evm.multicall({ allowFailure: true, contracts: vaults.map((x) => ({ address: x.address, abi: parseAbi(["function totalAssets() view returns (uint256)"]), functionName: "totalAssets" as const })) });
  const info = await v1VaultInfo(vaults).catch(() => new Map<string, V1Info>());
  // maxDeposit is the room left under the caps of a V1 vault's supply queue; V2 vaults always return 0 here, so
  // only vaults with a withdraw queue (V1) are read.
  const isV1 = vaults.map((x) => queuesMemo.has(x.address.toLowerCase()));
  const room = await evm.multicall({ allowFailure: true, contracts: vaults.map((x) => ({ address: x.address, abi: parseAbi(["function maxDeposit(address) view returns (uint256)"]), functionName: "maxDeposit" as const, args: ["0x000000000000000000000000000000000000dEaD"] as const })) });
  const v: MorphoVault[] = [];
  vaults.forEach((x, i) => {
    if (totals[i].status !== "success") return;
    const asset = withPx(x.asset, px);
    // V1 vaults: allocation-weighted supply APY net of the vault fee, on-chain. V2 vaults: DefiLlama's figure.
    const llama = rows.find((r) => r.project === "morpho-blue" && r.symbol === x.symbol.toUpperCase())?.apyBase ?? llamaVaultApy(x.symbol);
    const inf = info.get(x.address.toLowerCase());
    const apy = inf?.apy ?? llama ?? x.apy ?? null;
    if (apy == null) return;
    const roomUsd = isV1[i] && room[i].status === "success" ? (Number(room[i].result as bigint) / 10 ** asset.decimals) * asset.priceUsd : undefined;
    const scale = asset.priceUsd / 10 ** asset.decimals;
    const tot = inf ? inf.alloc.reduce((a, b) => a + b.assets, 0) : 0;
    const alloc: VaultAlloc[] | undefined = inf?.alloc.map(({ assets, liquid, ...r }) => ({ ...r, usd: assets * scale, share: tot > 0 ? assets / tot : 0, liquidUsd: liquid * scale }));
    v.push({ address: x.address, symbol: x.symbol, name: x.name, curator: x.curator, apy, tvlUsd: (Number(totals[i].result as bigint) / 10 ** asset.decimals) * asset.priceUsd, asset, roomUsd, liquidShare: inf?.liquidShare, fee: inf?.fee, alloc });
  });
  vMemo = { at: Date.now(), v: v.sort((a, b) => b.tvlUsd - a.tvlUsd) };
  return vMemo.v;
}

/** A wallet's open Morpho Blue borrows on HyperEVM, read from the chain. */
export async function morphoPositions(user: Address): Promise<MorphoPosition[]> {
  const markets = await morphoMarkets();
  const pos = await evm.multicall({ allowFailure: true, contracts: markets.map((m) => ({ address: MORPHO, abi: morphoAbi, functionName: "position" as const, args: [m.id, user] as const })) });
  const open = markets.map((m, i) => ({ m, p: pos[i].status === "success" ? (pos[i].result as readonly [bigint, bigint, bigint]) : null })).filter((x) => x.p && (x.p[1] > 0n || x.p[2] > 0n));
  return Promise.all(open.map(async ({ m, p }) => {
    const [state, price] = await Promise.all([
      evm.readContract({ address: MORPHO, abi: morphoAbi, functionName: "market", args: [m.id] }),
      evm.readContract({ address: m.params.oracle, abi: oracleAbi, functionName: "price" })
    ]);
    const debtWei = p![1] > 0n ? sharesToAssets(p![1], state[2], state[3]) : 0n;
    const collateral = Number(p![2]) / 10 ** m.collateral.decimals;
    const debt = Number(debtWei) / 10 ** m.loan.decimals;
    // Oracle price = loan units per collateral unit × 1e36 (decimals-adjusted), so coll × price / 1e36 is in loan wei.
    const collInLoan = Number((p![2] * price) / 10n ** 36n) / 10 ** m.loan.decimals;
    const hf = debt > 0 ? (collInLoan * m.lltv) / debt : null;
    const lp = m.loan.priceUsd;
    return {
      market: m, collateral, debt, borrowShares: p![1].toString(),
      collateralUsd: collInLoan * lp, debtUsd: debt * lp, healthFactor: hf,
      liqPrice: debt > 0 && collateral > 0 ? (debt / (collateral * m.lltv)) * lp : null
    };
  }));
}

/** A wallet's MetaMorpho vault deposits on HyperEVM. */
export async function vaultPositions(user: Address): Promise<VaultPosition[]> {
  const vaults = await morphoVaults();
  const bal = await evm.multicall({ allowFailure: true, contracts: vaults.map((v) => ({ address: v.address, abi: vaultAbi, functionName: "balanceOf" as const, args: [user] as const })) });
  const held = vaults.map((v, i) => ({ v, s: bal[i].status === "success" ? (bal[i].result as bigint) : 0n })).filter((x) => x.s > 0n);
  return Promise.all(held.map(async ({ v, s }) => {
    const a = await evm.readContract({ address: v.address, abi: vaultAbi, functionName: "convertToAssets", args: [s] });
    const assets = Number(a) / 10 ** v.asset.decimals;
    return { vault: v, shares: s.toString(), assets, usd: assets * v.asset.priceUsd };
  }));
}
