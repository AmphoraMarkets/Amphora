import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { XRAY_LENDERS } from "@/lib/lenderXray";

export const metadata: Metadata = {
  title: "Lender X-ray",
  description: "Look inside HyperLend, HypurrFi and Felix on HyperEVM: risk settings, usage, caps, oracles, parameter changes and liquidations.",
  alternates: { canonical: "/lenders" }
};

const BLURB: Record<string, string> = { hyperlend: "Aave v3 pool · multi-asset", hypurrfi: "Aave v3 pool · multi-asset", felix: "Liquity V2 CDP · mints feUSD" };

export default function Lenders() {
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="lxl" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Lender X-ray · HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Look inside every lender.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Risk settings, how full each market is, caps, oracles and what changed recently, read from the chain. For Morpho, see the <Link href="/vaults">Vault X-ray</Link>.</p>
      </div>
      {Object.entries(XRAY_LENDERS).map(([id, name]) => (
        <Link key={id} href={`/lenders/${id}`} className="card" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12, textDecoration: "none", color: "inherit" }}>
          <Logo name={name} size={38} /><div style={{ flexGrow: 1 }}><div style={{ fontSize: 16, fontWeight: 600 }}>{name}</div><div style={{ fontSize: 12, color: "var(--muted)" }}>{BLURB[id]}</div></div><span aria-hidden style={{ color: "var(--muted)" }}>→</span>
        </Link>
      ))}
    </main>
  );
}
