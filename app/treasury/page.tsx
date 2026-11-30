import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { TreasuryApp } from "@/components/TreasuryApp";

export const metadata: Metadata = {
  title: "Treasury mode",
  description: "Group a DAO's or fund's wallets into one HyperEVM lending portfolio with a written risk policy (max per lender, minimum grade, minimum health, withdrawable share), alerts on breaches and a printable report.",
  alternates: { canonical: "/treasury" }
};

export default function Treasury() {
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" className="no-print" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="tm" /><Wordmark size={22} /></Link>
      <div className="no-print">
        <div className="label">For DAOs and funds · Treasury mode</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>One portfolio, one policy.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Put a treasury&apos;s wallets together, write down its risk rules, and Amphora checks them every 30 minutes across HyperLend, HypurrFi, Felix and Morpho. Breaches come as push alerts; the report prints or exports for the monthly update. Read-only: Amphora never moves funds.</p>
      </div>
      <TreasuryApp />
    </main>
  );
}
