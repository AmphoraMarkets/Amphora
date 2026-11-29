import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Logo } from "@/components/Logo";
import { morphoVaults } from "@/lib/morphoApi";
import { loadRisk } from "@/lib/riskdata";
import { vaultFlags } from "@/lib/vaultFlags";

export const revalidate = 300;
export const maxDuration = 60;
export const metadata: Metadata = {
  title: "Vault X-ray",
  description: "Every Morpho vault on HyperEVM: where it lends, how much can be withdrawn now, caps, fees and risk notes, read on-chain.",
  alternates: { canonical: "/vaults" }
};

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${(n / 1e3).toFixed(0)}K`);

export default async function Vaults() {
  const [vaults, risk] = await Promise.all([morphoVaults().catch(() => []), loadRisk(14).catch(() => [])]);
  const list = vaults.filter((v) => v.tvlUsd >= 50_000);
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 16 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="vxl" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Vault X-ray · Morpho on HyperEVM</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Look inside every vault.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Where each vault lends your deposit, how much of it could leave today, and what to watch. Read from the chain every few minutes.</p>
      </div>
      {list.map((v) => {
        const flags = vaultFlags(v, risk).filter((f) => f.level === "warn");
        return (
          <Link key={v.address} href={`/vaults/${v.address}`} className="card" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12, textDecoration: "none", color: "inherit" }}>
            <Logo name={/felix/i.test(v.name) ? "Felix" : "Morpho"} size={36} />
            <div style={{ flexGrow: 1, minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 600 }}>{v.name}</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>{v.asset.symbol} · {usd(v.tvlUsd)}{v.liquidShare != null ? ` · ${Math.round(v.liquidShare * 100)}% withdrawable` : ""}{v.alloc ? ` · ${v.alloc.filter((a) => a.collateral !== "idle" && a.usd > 1).length} markets` : " · V2"}</div>
            </div>
            {flags.length > 0 && <span className="pill pill-thin">{flags.length} to watch</span>}
            <span className="num" style={{ fontWeight: 600, color: "var(--aqua-deep)" }}>{v.apy.toFixed(2)}%</span>
          </Link>
        );
      })}
    </main>
  );
}
