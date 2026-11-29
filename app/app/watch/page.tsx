"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageTitle, Skeleton } from "@/components/app/ui";
import { useRisk } from "@/components/app/hooks";
import NetInterest from "@/components/app/NetInterest";
import StressTest from "@/components/app/StressTest";
import CombinedRisk from "@/components/app/CombinedRisk";
import type { ClearinghouseState } from "@/lib/hl";
import { Notice } from "@/components/app/Sheet";
import type { LenderPosition } from "@/lib/aave";
import type { FelixTrove } from "@/lib/felix";
import type { MorphoPosition } from "@/lib/morpho";
import { usd } from "@/lib/format";

type Saved = { address: `0x${string}`; label: string };
const KEY = "amphora.watchlist";
const isAddr = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s.trim());
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const load = (): Saved[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
const store = (v: Saved[]) => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(0, 20))); } catch {} };
const hfTone = (hf: number | null) => (hf == null || hf >= 1.4 ? ["var(--ok-bg)", "var(--ok-fg)"] : hf >= 1.1 ? ["var(--warn-bg)", "var(--warn-fg)"] : ["var(--err-bg)", "var(--err-fg)"]);

function Row({ name, hf, coll, debt, sub }: { name: string; hf: number | null; coll: number; debt: number; sub?: string }) {
  const [bg, fg] = hfTone(hf);
  return (
    <div className="card" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
      <div style={{ flexGrow: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{name}</div>
        <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>Collateral {usd(coll, true)} · Debt {usd(debt, true)}{sub ? ` · ${sub}` : ""}</div>
      </div>
      <span className="pill num" style={{ background: bg, color: fg }}>{hf == null ? "no debt" : hf > 99 ? ">99" : hf.toFixed(2)}</span>
    </div>
  );
}

type Agg = { address: string; label: string; worth: number; debt: number; netMonth: number; hf: number | null };

/** Totals across every saved wallet: net worth in lending, debt, net interest per month and the riskiest loan. */
function AllWallets({ list, onPick }: { list: Saved[]; onPick: (a: string) => void }) {
  const q = useQuery({
    queryKey: ["watch-all", list.map((s) => s.address).join(",")],
    queryFn: async (): Promise<Agg[]> => Promise.all(list.map(async (s) => {
      const [n, l] = await Promise.all([
        fetch(`/api/v1/wallets/${s.address}/interest`).then((r) => r.json()).catch(() => null),
        fetch(`/api/v1/wallets/${s.address}/loans`).then((r) => r.json()).catch(() => null)
      ]) as [{ netWorthUsd?: number; netMonthUsd?: number } | null, { positions?: LenderPosition[]; felix?: FelixTrove[]; morpho?: MorphoPosition[] } | null];
      const hfs = [...(l?.positions ?? []).filter((p) => p.debtUsd > 1).map((p) => p.healthFactor), ...(l?.felix ?? []).map((t) => t.healthFactor), ...(l?.morpho ?? []).filter((m) => m.debt > 0).map((m) => m.healthFactor)].filter((x): x is number => x != null);
      const debt = (l?.positions ?? []).reduce((a, p) => a + p.debtUsd, 0) + (l?.felix ?? []).reduce((a, t) => a + t.debt, 0) + (l?.morpho ?? []).reduce((a, m) => a + m.debtUsd, 0);
      return { address: s.address, label: s.label, worth: n?.netWorthUsd ?? 0, debt, netMonth: n?.netMonthUsd ?? 0, hf: hfs.length ? Math.min(...hfs) : null };
    })),
    staleTime: 60_000
  });
  if (list.length < 2) return null;
  const rows = q.data ?? [];
  const tot = rows.reduce((a, r) => ({ worth: a.worth + r.worth, debt: a.debt + r.debt, net: a.net + r.netMonth }), { worth: 0, debt: 0, net: 0 });
  const worst = rows.filter((r) => r.hf != null).sort((a, b) => (a.hf as number) - (b.hf as number))[0];
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="label">All saved wallets · {list.length}</div>
      {q.isLoading ? <Skeleton h={90} /> : (
        <>
          <div className="num" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
            {[["Net worth", usd(tot.worth, true)], ["Debt", usd(tot.debt, true)], ["Net interest", `${tot.net >= 0 ? "+" : "−"}${usd(Math.abs(tot.net), Math.abs(tot.net) >= 10_000)}/mo`], ["Riskiest", worst ? `${worst.label} · ${(worst.hf as number).toFixed(2)}` : "no loans"]].map(([k, v]) => (
              <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div style={{ fontWeight: 600, fontSize: 15 }}>{v}</div></div>
            ))}
          </div>
          {rows.map((r) => {
            const [bg, fg] = hfTone(r.hf);
            return (
              <button key={r.address} onClick={() => onPick(r.address)} style={{ display: "flex", alignItems: "center", gap: 10, border: 0, background: "transparent", cursor: "pointer", minHeight: 40, padding: 0, color: "var(--ink)", textAlign: "left" }}>
                <span style={{ flexGrow: 1, fontWeight: 600, fontSize: 14 }}>{r.label}</span>
                <span className="num" style={{ fontSize: 13, color: "var(--ink-2)" }}>{usd(r.worth, true)}</span>
                <span className="pill num" style={{ background: bg, color: fg }}>{r.hf == null ? "—" : r.hf.toFixed(2)}</span>
              </button>
            );
          })}
        </>
      )}
    </div>
  );
}

/** Read-only view of any wallet: nothing is signed here, and nothing is sent anywhere but Amphora's read APIs. */
export default function WatchPage() {
  const [input, setInput] = useState("");
  const [addr, setAddr] = useState<`0x${string}` | null>(null);
  const [list, setList] = useState<Saved[]>([]);
  useEffect(() => {
    setList(load());
    const a = new URLSearchParams(window.location.search).get("address");
    if (a && isAddr(a)) { setAddr(a as `0x${string}`); setInput(a); }
  }, []);
  function open(a: string) {
    if (!isAddr(a)) return;
    setAddr(a.trim() as `0x${string}`);
    history.replaceState(null, "", `/app/watch?address=${a.trim()}`);
  }
  const loans = useQuery({ queryKey: ["watch", addr], enabled: !!addr, queryFn: async () => (await (await fetch(`/api/lenders?user=${addr}`)).json()) as { positions: LenderPosition[]; felix: FelixTrove[]; morpho?: MorphoPosition[] } });
  const risk = useRisk();
  const perps = useQuery({ queryKey: ["watch-perps", addr], enabled: !!addr, queryFn: async () => (await (await fetch(`/api/account?user=${addr}`)).json()) as ClearinghouseState });
  const saved = !!addr && list.some((s) => s.address.toLowerCase() === addr.toLowerCase());
  const d = loans.data;
  const count = (d?.positions?.length ?? 0) + (d?.felix?.length ?? 0) + (d?.morpho?.length ?? 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 720 }}>
      <PageTitle eyebrow="Read-only" title="Watch a wallet" sub="Paste any HyperEVM address to see its loans, health, net interest and how it holds up if prices fall. Save several to see them added up." />
      <form onSubmit={(e) => { e.preventDefault(); open(input); }} style={{ display: "flex", gap: 8 }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="0x…" aria-label="Wallet address" spellCheck={false}
          className="num" style={{ flexGrow: 1, minWidth: 0, minHeight: 48, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", fontSize: 15, background: "var(--surface)", color: "var(--ink)" }} />
        <button type="submit" disabled={!isAddr(input)} className="btn btn-dark" style={{ minHeight: 48, padding: "0 18px", opacity: isAddr(input) ? 1 : 0.55 }}>View</button>
      </form>
      {list.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {list.map((s) => (
            <span key={s.address} style={{ display: "inline-flex", alignItems: "center", borderRadius: 999, background: addr?.toLowerCase() === s.address.toLowerCase() ? "var(--navy)" : "var(--surface-2)", color: addr?.toLowerCase() === s.address.toLowerCase() ? "var(--on-navy)" : "var(--ink)" }}>
              <button onClick={() => { setInput(s.address); open(s.address); }} style={{ border: 0, background: "transparent", color: "inherit", cursor: "pointer", minHeight: 36, padding: "0 4px 0 12px", fontSize: 13, fontWeight: 600 }}>{s.label}</button>
              <button aria-label={`Remove ${s.label}`} onClick={() => { const v = list.filter((x) => x.address !== s.address); setList(v); store(v); }} style={{ border: 0, background: "transparent", color: "inherit", cursor: "pointer", minHeight: 36, minWidth: 32, fontSize: 15 }}>×</button>
            </span>
          ))}
        </div>
      )}
      <AllWallets list={list} onPick={(a) => { setInput(a); open(a); }} />
      {addr && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <a href={`https://hyperevmscan.io/address/${addr}`} target="_blank" rel="noopener noreferrer" className="num" style={{ fontSize: 14, fontWeight: 600 }}>{short(addr)}</a>
            <div style={{ display: "flex", gap: 6 }}>
              {!saved && <button onClick={() => { const label = prompt("Name this wallet", short(addr)) ?? short(addr); const v = [{ address: addr, label: label.slice(0, 24) || short(addr) }, ...list]; setList(v); store(v); }} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>Save</button>}
              <button onClick={() => navigator.clipboard?.writeText(`${location.origin}/app/watch?address=${addr}`)} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>Copy link</button>
            </div>
          </div>
          {loans.isLoading && <Skeleton h={120} />}
          {loans.isError && <Notice tone="error">Could not load this wallet right now.</Notice>}
          {d && count === 0 && <Notice tone="ok">No open loans on HyperLend, HypurrFi, Felix or Morpho for this wallet.</Notice>}
          {d?.positions?.map((p) => <Row key={p.id} name={p.name} hf={p.debtUsd > 0.01 ? p.healthFactor : null} coll={p.collateralUsd} debt={p.debtUsd} />)}
          {d?.felix?.map((t) => <Row key={t.id} name={`Felix ${t.branch} trove`} hf={t.healthFactor} coll={t.collUsd} debt={t.debt} sub={`liq. ${usd(t.liquidationPrice)}`} />)}
          {d?.morpho?.map((l) => <Row key={l.market.id} name={`Morpho ${l.market.collateral.symbol}/${l.market.loan.symbol}`} hf={l.debt > 0 ? l.healthFactor : null} coll={l.collateralUsd} debt={l.debtUsd} sub={l.liqPrice ? `liq. ${usd(l.liqPrice)}` : undefined} />)}
          {perps.data && Number(perps.data.marginSummary?.accountValue ?? 0) > 1 && (
            <div className="card" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ flexGrow: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>Hyperliquid perps</div>
                <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>Account {usd(Number(perps.data.marginSummary.accountValue), true)} · margin used {usd(Number(perps.data.marginSummary.totalMarginUsed ?? 0), true)} · {perps.data.assetPositions?.length ?? 0} positions</div>
              </div>
              <span className="pill num" style={{ background: "var(--surface-2)", color: "var(--ink)" }}>{(Number(perps.data.marginSummary.totalNtlPos) / Math.max(1, Number(perps.data.marginSummary.accountValue))).toFixed(1)}x</span>
            </div>
          )}
          {d && <CombinedRisk perps={perps.data} mids={Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid]))} positions={d.positions} felix={d.felix} morpho={d.morpho} />}
          <NetInterest wallet={addr} />
          {d && <StressTest positions={d.positions} felix={d.felix} morpho={d.morpho} mids={Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid]))} />}
          <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>Public on-chain data. Saved wallets stay in this browser only.</p>
        </>
      )}
    </div>
  );
}
