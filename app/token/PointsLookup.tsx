"use client";
import { useState } from "react";

type Res = { points: { vault: number; supply: number; borrow: number; protect: number; total: number; days: number } | null; rank: number | null; wallets: number; asOf: string | null };
const n = (x: number) => Math.round(x).toLocaleString("en-US");

/** Look up a wallet's Amphora Points. (Public pages have no wallet connection, so the address is typed or pasted.) */
export default function PointsLookup() {
  const [a, setA] = useState("");
  const [r, setR] = useState<Res | null>(null);
  const [err, setErr] = useState("");
  const go = async (addr: string) => {
    setErr(""); setR(null);
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) { setErr("Enter a wallet address (0x…)."); return; }
    const res = await fetch(`/api/points?address=${addr}`);
    if (!res.ok) { setErr("Points could not be read just now. Try again in a minute."); return; }
    setR(await res.json());
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <form onSubmit={(e) => { e.preventDefault(); go(a); }} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input id="pts" aria-label="Wallet address" value={a} onChange={(e) => setA(e.target.value.trim())} placeholder="0x… wallet address" className="num" style={{ flex: 1, minWidth: 220, minHeight: 46, padding: "0 14px", borderRadius: 12, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 15 }} />
        <button className="btn btn-aqua" style={{ minHeight: 46 }}>Check points</button>
      </form>
      {err && <p role="alert" style={{ margin: 0, fontSize: 14, color: "var(--err-fg)" }}>{err}</p>}
      {r && (r.points ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 12 }}>
          {[["Total", n(r.points.total)], ["Rank", r.rank ? `#${r.rank} of ${r.wallets}` : "—"], ["Vault", n(r.points.vault)], ["Amphora markets", n(r.points.supply + r.points.borrow)], ["Protected loans", n(r.points.protect)], ["Days counted", String(r.points.days)]].map(([k, v]) => (
            <div key={k}><div style={{ fontSize: 13, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 22, fontWeight: 650 }}>{v}</div></div>
          ))}
          <p style={{ gridColumn: "1 / -1", margin: 0, fontSize: 12, color: "var(--muted)" }}>Counted on {r.asOf ?? "—"} (UTC); updated once a day.</p>
        </div>
      ) : <p style={{ margin: 0, fontSize: 14 }}>No points for this wallet yet. Points come from USDC in the Amphora vault, positions in Amphora&apos;s markets and loans under auto-protect.</p>)}
    </div>
  );
}
