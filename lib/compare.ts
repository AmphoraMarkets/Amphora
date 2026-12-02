import { within } from "./within";
import { GET as ratesGET } from "@/app/api/rates/route";
import { GET as gradesGET } from "@/app/api/grades/route";
import { badDebt } from "@/lib/badDebt";
import { unstable_cache } from "next/cache";

/** Lenders that can be compared head to head, with what kind of lender each is. */
export const LENDERS = {
  hyperlend: { name: "HyperLend", kind: "Pooled lending (Aave-style)", xray: true, url: "https://app.hyperlend.finance" },
  hypurrfi: { name: "HypurrFi", kind: "Pooled lending (Aave-style)", xray: true, url: "https://app.hypurr.fi" },
  felix: { name: "Felix", kind: "CDP: mint feUSD against collateral", xray: true, url: "https://www.usefelix.xyz" },
  morpho: { name: "Morpho", kind: "Isolated markets, one collateral each", xray: false, url: "https://app.morpho.org" },
  euler: { name: "Euler", kind: "Modular vaults", xray: false, url: "https://app.euler.finance" }
} as const;
export type LenderId = keyof typeof LENDERS;
export const IDS = Object.keys(LENDERS) as LenderId[];
export const PAIRS = IDS.flatMap((a, i) => IDS.slice(i + 1).map((b) => `${a}-vs-${b}`));
export const parsePair = (s: string): [LenderId, LenderId] | null => {
  const m = s.match(/^([a-z]+)-vs-([a-z]+)$/);
  return m && m[1] in LENDERS && m[2] in LENDERS && m[1] !== m[2] ? [m[1] as LenderId, m[2] as LenderId] : null;
};

export const COLLS = ["HYPE", "BTC", "ETH"] as const;
const BORROWS = ["USDC", "USDT0", "feUSD"] as const;
type Quote = { lender: { id: string; name: string }; borrowApy: number; maxLtv: number; liquidityUsd: number; borrowSymbol?: string; open?: boolean };
export type Best = { apy: number; maxLtv: number; liquidityUsd: number; asset: string; open: boolean } | null;
export type Side = { id: LenderId; best: Record<(typeof COLLS)[number], Best>; liquidityUsd: number; grade: string | null; score: number | null; badDebtUsd: number | null };

async function quotes(collateral: string, borrow: string): Promise<Quote[]> {
  const r = await ratesGET(new Request(`http://x/api/rates?collateral=${collateral}&borrow=${borrow}`)).catch(() => null);
  return r?.ok ? ((await r.json()) as { quotes: Quote[] }).quotes : [];
}

/** Live numbers for every comparable lender: cheapest open stablecoin loan per collateral, grade and bad debt. */
async function load(): Promise<Record<LenderId, Side>> {
  const [grid, gradesRes, bd] = await Promise.all([
    Promise.all(COLLS.flatMap((c) => BORROWS.map(async (b) => ({ c, b, q: await within(quotes(c, b), 60_000, [] as Awaited<ReturnType<typeof quotes>>) })))),
    within(gradesGET(new Request("http://x/api/grades?compact=1")), 45_000, null),
    within(badDebt(), 45_000, null)
  ]);
  const grades = gradesRes?.ok ? ((await gradesRes.json()) as Record<string, { grade: string; score: number }>) : {};
  const out = {} as Record<LenderId, Side>;
  for (const id of IDS) {
    const best = {} as Side["best"];
    let liq = 0;
    for (const c of COLLS) {
      const mine = grid.filter((g) => g.c === c).flatMap((g) => g.q.filter((q) => q.lender.id === id).map((q) => ({ ...q, asset: q.borrowSymbol ?? g.b })));
      // Cheapest open loan; if none is open, the deepest closed one (a near-empty pool's rate would mislead).
      const pick = mine.filter((q) => q.open !== false).sort((a, b) => a.borrowApy - b.borrowApy)[0] ?? mine.sort((a, b) => (b.liquidityUsd || 0) - (a.liquidityUsd || 0))[0];
      best[c] = pick ? { apy: pick.borrowApy, maxLtv: pick.maxLtv, liquidityUsd: pick.liquidityUsd, asset: pick.asset, open: pick.open !== false } : null;
      liq = Math.max(liq, ...mine.map((q) => q.liquidityUsd || 0));
    }
    // Morpho grades are per market: use the median of the graded markets.
    const g = grades[id] ?? (() => {
      const ms = Object.entries(grades).filter(([k]) => k.startsWith(`${id}:`)).map(([, v]) => v).sort((a, b) => a.score - b.score);
      return ms.length ? ms[Math.floor(ms.length / 2)] : null;
    })();
    const b = bd?.byProtocol.find((p) => p.protocolId === id);
    out[id] = { id, best, liquidityUsd: liq, grade: g?.grade ?? null, score: g?.score ?? null, badDebtUsd: bd ? b?.shortfallUsd ?? 0 : null };
  }
  return out;
}

/** Shared across /compare, every pair page and their share images; refreshed at most every 5 minutes. */
export const compareData = unstable_cache(load, ["compare-v1"], { revalidate: 300 });
