import { safeLtv, tier, type Tier } from "./risk";

/** Native HYPE bridge between HyperEVM and Elysium (Arbitrum Orbit). Addresses from Elysium docs. */
export const ELYSIUM_BRIDGE = {
  inbox: "0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff" as const, // HyperEVM
  arbSys: "0x0000000000000000000000000000000000000064" as const // Elysium
};

export type ElysiumToken = {
  symbol: string; name: string; address: string; image: string | null;
  priceUsd: number; change24h: number; volume24h: number; liquidityUsd: number;
  depth2Est: number; safeLtv: number; tier: Tier; pool: string;
};

const SKIP = new Set(["0x0000000000000000000000000000000000000000", "0xba876237b0f021a6c6d852d6c26e107997cc5e81", "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65"]); // HYPE, WHYPE, USDC

type GtPool = { id: string; attributes: { name: string; address: string; reserve_in_usd: string | null; base_token_price_usd: string | null; quote_token_price_usd: string | null; volume_usd: { h24: string }; price_change_percentage: { h24: string } }; relationships: { base_token: { data: { id: string } }; quote_token: { data: { id: string } } } };
type GtToken = { id: string; type: string; attributes: { address: string; name: string; symbol: string; image_url: string | null } };

/**
 * Elysium tokens ranked from DEX liquidity (GeckoTerminal). An AMM has no order book, so 2% depth is estimated
 * as 1% of pooled liquidity, then run through the same safe-LTV curve Amphora uses for HyperCore markets.
 */
export async function loadElysiumTokens(): Promise<ElysiumToken[]> {
  const pages = await Promise.all([1, 2, 3].map((p) =>
    fetch(`https://api.geckoterminal.com/api/v2/networks/elysium/pools?sort=h24_volume_usd_desc&include=base_token,quote_token&page=${p}`, { headers: { accept: "application/json" }, next: { revalidate: 300 } })
      .then((r) => (r.ok ? r.json() : { data: [], included: [] })).catch(() => ({ data: [], included: [] }))));
  const tokens = new Map<string, GtToken["attributes"]>();
  const pools: GtPool[] = [];
  for (const pg of pages) {
    for (const t of (pg.included ?? []) as GtToken[]) if (t.type === "token") tokens.set(t.id, t.attributes);
    pools.push(...((pg.data ?? []) as GtPool[]));
  }
  const agg = new Map<string, ElysiumToken & { bestLiq: number }>();
  for (const p of pools) {
    const liq = Number(p.attributes.reserve_in_usd ?? 0);
    for (const side of ["base", "quote"] as const) {
      const tk = tokens.get(p.relationships[`${side}_token`].data.id);
      if (!tk || SKIP.has(tk.address.toLowerCase())) continue;
      const price = Number(p.attributes[`${side}_token_price_usd`] ?? 0);
      const cur = agg.get(tk.address) ?? { symbol: tk.symbol, name: tk.name, address: tk.address, image: tk.image_url && !tk.image_url.includes("missing") ? tk.image_url : null, priceUsd: price, change24h: 0, volume24h: 0, liquidityUsd: 0, depth2Est: 0, safeLtv: 0, tier: "Too thin" as Tier, pool: p.attributes.address, bestLiq: -1 };
      cur.liquidityUsd += liq;
      cur.volume24h += Number(p.attributes.volume_usd.h24 ?? 0);
      if (liq > cur.bestLiq) {
        cur.bestLiq = liq; cur.pool = p.attributes.address; cur.priceUsd = price;
        cur.change24h = side === "base" ? Number(p.attributes.price_change_percentage.h24 ?? 0) / 100 : cur.change24h;
      }
      agg.set(tk.address, cur);
    }
  }
  return [...agg.values()]
    // Drop look-alike symbols (non-ASCII, e.g. Cyrillic "е") and dust-priced tokens.
    .filter((t) => t.liquidityUsd > 10_000 && /^[\x20-\x7E]+$/.test(t.symbol + t.name) && t.priceUsd > 1e-6)
    .map(({ bestLiq, ...t }) => { void bestLiq; const d = t.liquidityUsd * 0.01; const l = safeLtv(d); return { ...t, depth2Est: d, safeLtv: l, tier: tier(l) }; })
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    // Copycats reuse popular symbols; keep only the most liquid token per symbol.
    .filter((t, i, all) => all.findIndex((x) => x.symbol.toLowerCase() === t.symbol.toLowerCase()) === i)
    .slice(0, 20);
}
