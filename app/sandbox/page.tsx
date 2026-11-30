import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { SandboxTool } from "@/components/SandboxTool";

export const metadata: Metadata = {
  title: "Risk sandbox for lenders",
  description: "Test a liquidation threshold, LLTV or minimum collateral ratio change on HyperEVM lenders before making it: loans hit at once, liquidation cascade and bad debt under a price shock.",
  alternates: { canonical: "/sandbox" }
};

export default function Sandbox() {
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="sb" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">For lenders and curators · Risk sandbox</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Try it before you ship it.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>Pick a setting, propose a new value, and Amphora replays every known position under both: which loans would be liquidatable the moment it lands, how much collateral would be sold as the price falls, and the bad debt after a shock, next to real order-book depth.</p>
      </div>
      <SandboxTool />
      <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Running a lender or vault on HyperEVM and want this on your own data, or as a check in your governance flow? <Link href="/webhooks">Webhooks</Link> · <Link href="/docs">API</Link> · <Link href="/grades">Grades</Link></p>
    </main>
  );
}
