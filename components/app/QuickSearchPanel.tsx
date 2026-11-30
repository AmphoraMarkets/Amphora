"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useRisk } from "./hooks";
import { Icon } from "../Icon";
import { Logo } from "../Logo";

type Item = { label: string; hint: string; href: string; keys: string; coin?: string };

const PAGES: Item[] = [
  ["Dashboard", "Balances, loans and health", "/app", "home overview portfolio"],
  ["Borrow", "Best rate across every lender", "/app/borrow", "loan borrow usdc feusd leverage"],
  ["Repay or manage a loan", "From the dashboard loan cards", "/app#loans", "repay close manage collateral health"],
  ["Earn", "Strategies and pools", "/app/earn", "yield supply stake deposit vault apy"],
  ["Markets", "Safe LTV for every asset", "/app/markets", "ltv depth tier"],
  ["Swap", "Swap on HyperEVM", "/app/swap", "trade exchange"],
  ["Elysium", "Bridge and balances on Elysium", "/app/elysium", "bridge gas l2"],
  ["Your automations", "Guards, stops and refinancing", "/app/automations", "auto protect stop loss refinance keeper turn off"],
  ["Permissions", "Everything you approved, with Revoke", "/app/permissions", "revoke approval allowance"],
  ["History", "Past transactions and keeper actions", "/app/history", "activity transactions"],
  ["Yearly report", "Interest earned and paid", "/app/report", "tax report csv"],
  ["Watch a wallet", "Follow any address read-only", "/app/watch", "watch follow address"],
  ["Receive a loan", "Get a loan handed to you", "/app/receive", "transfer receive"],
  ["Curator tools", "Create a Morpho market or vault", "/app/curate", "morpho market vault create"],
  ["Getting started", "A first loan, step by step", "/app/start", "start guide tutorial"],
  ["Liquidation radar", "Loans closest to liquidation", "/radar", "liquidation risk"],
  ["Help center", "Guides and failed transactions", "/help", "help faq support"],
  ["Status", "Is everything up?", "/status", "status uptime down"]
].map(([label, hint, href, keys]) => ({ label, hint, href, keys }));

const score = (it: Item, q: string) => {
  const l = it.label.toLowerCase(), k = `${l} ${it.keys} ${it.hint.toLowerCase()}`;
  if (!q) return 1;
  if (l.startsWith(q)) return 4;
  if (l.includes(q)) return 3;
  return q.split(/\s+/).every((w) => k.includes(w)) ? 2 : 0;
};

/** The palette itself; loaded only when opened. Arrow keys move, Enter opens, Escape closes. */
export default function QuickSearchPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const risk = useRisk();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const items = useMemo(() => {
    const markets: Item[] = (risk.data?.assets ?? []).map((a) => ({ label: a.coin, hint: a.safeLtv ? `Safe LTV ${Math.round(a.safeLtv * 100)}% · ${a.tier}` : "Not borrowable", href: `/app/markets/${a.coin}`, keys: "market coin asset", coin: a.coin }));
    const t = q.trim().toLowerCase();
    return [...PAGES, ...markets].map((it) => ({ it, s: score(it, t) + (it.coin && t && it.coin.toLowerCase() === t ? 3 : 0) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).slice(0, t ? 12 : 10).map((x) => x.it);
  }, [q, risk.data]);

  useEffect(() => { setI(0); }, [q]);
  useEffect(() => { list.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" }); }, [i]);
  const go = (it?: Item) => { if (!it) return; onClose(); router.push(it.href); };

  return (
    <div role="dialog" aria-modal="true" aria-label="Quick search" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(10,18,34,0.45)", display: "flex", justifyContent: "center", alignItems: "flex-start", padding: "10vh 14px 0" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ width: "100%", maxWidth: 560, padding: 0, overflow: "hidden", background: "var(--surface)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 16px", borderBottom: "1px solid var(--line)" }}>
          <Icon name="search" size={18} color="var(--muted)" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages and markets" aria-label="Search pages and markets"
            aria-controls="qs-list" aria-activedescendant={items[i] ? `qs-${i}` : undefined} role="combobox" aria-expanded="true"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); go(items[i]); }
              else if (e.key === "Escape") onClose();
            }}
            style={{ flex: 1, minHeight: 56, border: 0, background: "transparent", fontSize: 16, outline: "none", color: "var(--ink)" }} />
          <kbd className="num hide-sm" style={{ fontSize: 11, border: "1px solid var(--line)", borderRadius: 5, padding: "1px 6px", color: "var(--muted)" }}>Esc</kbd>
        </div>
        <ul id="qs-list" ref={list} role="listbox" aria-label="Results" style={{ listStyle: "none", margin: 0, padding: 6, maxHeight: "55vh", overflowY: "auto" }}>
          {items.length === 0 && <li style={{ padding: "16px 12px", fontSize: 14, color: "var(--muted)" }}>Nothing found for “{q}”.</li>}
          {items.map((it, k) => (
            <li key={`${it.label}-${it.href}`} id={`qs-${k}`} data-i={k} role="option" aria-selected={k === i} onMouseMove={() => setI(k)} onClick={() => go(it)}
              style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 12, cursor: "pointer", background: k === i ? "var(--surface-2)" : "transparent" }}>
              {it.coin ? <Logo name={it.coin} size={24} /> : <span style={{ width: 24, height: 24, display: "grid", placeItems: "center", color: "var(--ink-2)" }}><Icon name="arrow" size={16} /></span>}
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <span style={{ fontWeight: 600, fontSize: 15 }}>{it.label}</span>
                <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{it.hint}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
