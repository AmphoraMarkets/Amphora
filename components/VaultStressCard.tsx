import { vaultStress } from "@/lib/vaultStress";

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);

/** Server component: the vault's stress table (coin × fall → depositor loss). */
export async function VaultStressCard({ address }: { address: string }) {
  const s = await vaultStress(address).catch(() => null);
  if (!s) return null;
  const coins = (["HYPE", "BTC", "ETH"] as const).filter((c) => (s.exposure[c] ?? 0) > 1);
  if (!coins.length) return <div className="card" style={{ fontSize: 14 }}><div className="label">Stress test</div><div style={{ marginTop: 6, color: "var(--ink-2)" }}>This vault lends only against collateral that moves with its loan asset or against dollars, so a fall in HYPE, BTC or ETH does not hit it directly.</div></div>;
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10, overflowX: "auto" }}>
      <div className="label">Stress test · what depositors would lose</div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 420 }}>
        <thead><tr style={{ textAlign: "left", color: "var(--muted)", fontSize: 12 }}><th style={{ padding: 6 }}>If this falls</th>{[20, 40, 60].map((d) => <th key={d} style={{ padding: 6 }}>−{d}%</th>)}</tr></thead>
        <tbody>{coins.map((c) => (
          <tr key={c} style={{ borderTop: "1px solid var(--line)" }}>
            <td style={{ padding: 6 }}><b>{c}</b> <span style={{ fontSize: 12, color: "var(--muted)" }}>{usd(s.exposure[c])} lent against it</span></td>
            {s.cells.filter((x) => x.coin === c).map((x) => <td key={x.drop} className="num" style={{ padding: 6, fontWeight: 600, color: x.lossPct > 0.01 ? "var(--err-fg)" : x.lossPct > 0.001 ? "var(--warn-fg)" : "var(--ok-fg)" }} title={x.markets.map((m) => `${m.market}: ${usd(m.lossUsd)}`).join("\n")}>{x.lossUsd < 1 ? "none" : `${usd(x.lossUsd)} · ${(x.lossPct * 100).toFixed(2)}%`}</td>)}
          </tr>
        ))}</tbody>
      </table>
      <span style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Every borrower in the vault&apos;s markets is replayed: loans pushed past the LLTV are liquidated and their collateral sold with 2% slippage while lenders&apos; combined selling fits the Hyperliquid book, more when it does not (from the liquidation map). What the sale cannot cover is bad debt, shared by each market&apos;s suppliers. Instant fall, no time to react; an estimate, not a promise.</span>
    </div>
  );
}
