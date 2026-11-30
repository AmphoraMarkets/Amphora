import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";

export const metadata: Metadata = {
  title: "Security",
  description: "How Amphora keeps funds safe: non-custodial routing, a guarded lending market with fuzzed invariants and static analysis, and how to report a vulnerability.",
  alternates: { canonical: "/security" }
};

const REPORT = "https://github.com/AmphoraMarkets/Amphora/security/advisories/new";
const AUDIT = "https://github.com/AmphoraMarkets/Amphora/blob/main/contracts/AUDIT.md";

const H = ({ n, children }: { n: string; children: React.ReactNode }) => (
  <h2 className="serif" style={{ margin: "52px 0 14px", fontSize: "clamp(30px, 4vw, 42px)", lineHeight: 1.05, display: "flex", alignItems: "baseline", gap: 14 }}><span className="num" style={{ fontSize: 14, color: "#1FB5A6" }}>{n}</span>{children}</h2>
);
const P = ({ children }: { children: React.ReactNode }) => <p style={{ margin: "0 0 14px", fontSize: 16, lineHeight: 1.7, color: "var(--ink-2)" }}>{children}</p>;

const SCOPE = "https://github.com/AmphoraMarkets/Amphora/blob/main/contracts/AUDIT-SCOPE.md";
// Flip BOUNTY_LIVE and fill the amounts when the funded program opens.
const BOUNTY_LIVE = false;
const BOUNTY: [string, string, string][] = [
  ["Critical", "Any loss or freeze of user funds, or a keeper key able to take funds", "TBD"],
  ["High", "Actions on a position beyond the limits its owner set (trigger, slippage, rate cap)", "TBD"],
  ["Medium", "A user's automation can be blocked or griefed so it fails when needed", "TBD"],
  ["Low", "Wrong numbers or misleading state in the app with no direct loss", "TBD"]
];

export default function Security() {
  const stats = [["13", "unit tests passing"], ["5,000", "random actions fuzzed"], ["7", "invariants checked every step"], ["0", "Slither findings in our code"]];
  const roles = [
    ["Owner", "Queue higher limits (24 h timelock), set caps and roles, take protocol reserves", "Touch user funds, swap the oracle, skip the timelock, exceed 70% LTV"],
    ["Guardian", "Pause new deposits and borrows", "Block repay, withdrawals or liquidations"],
    ["Risk keeper", "Lower limits instantly when depth thins", "Raise anything"]
  ];
  return (
    <div style={{ position: "relative", minHeight: "100vh", overflowX: "clip" }}>
      <div className="blob" style={{ width: 380, height: 380, left: -140, top: -80, background: "#BDF3E7" }} />
      <div className="blob" style={{ width: 340, height: 340, right: -120, top: 360, background: "#DCD7FF" }} />
      <header style={{ position: "sticky", top: 12, zIndex: 20, padding: "0 12px" }}>
        <div className="glass" style={{ maxWidth: 1080, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 60, padding: "0 8px 0 18px", borderRadius: 999 }}>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="sc" /><Wordmark size={23} /><span className="label hide-sm" style={{ marginLeft: 8 }}>Security</span></Link>
          <Link href="/app" className="btn btn-dark" style={{ minHeight: 46, padding: "0 20px" }}>Launch app <Icon name="arrow" size={16} /></Link>
        </div>
      </header>
      <main style={{ position: "relative", maxWidth: 820, margin: "0 auto", padding: "40px 20px 100px" }}>
        <div className="label">Security</div>
        <h1 className="serif" style={{ margin: "6px 0 16px", fontSize: "clamp(48px, 7vw, 84px)", lineHeight: 0.95 }}>Your keys. Your <em className="grad">collateral.</em></h1>
        <P>Everything live on Amphora today is non-custodial. Borrowing, repaying, refinancing, Felix troves, the HYPE hedge and the Elysium bridge all sign from your wallet straight to the protocol you chose. Amphora never holds your funds.</P>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, margin: "26px 0 8px" }}>
          {stats.map(([n, l]) => (
            <div key={l} className="card" style={{ padding: "14px 16px" }}>
              <div className="num" style={{ fontSize: 30, fontWeight: 600 }}>{n}</div>
              <div style={{ fontSize: 13, color: "var(--muted)" }}>{l}</div>
            </div>
          ))}
        </div>

        <H n="01">What runs today</H>
        <P><b>Routing, not custody.</b> When you borrow, repay or move a loan, Amphora builds the transactions and your wallet signs them against HyperLend, HypurrFi or Felix contracts. Before the final borrow step, Amphora reads the lender&apos;s own limit for your account. Markets that a lender has frozen or paused on-chain are marked closed and never recommended.</P>
        <P><b>The hedge.</b> One-click trading on Hyperliquid uses a trading key that lives only in your browser. Your wallet approves it once; it can place orders but can never withdraw. You can revoke it on Hyperliquid at any time.</P>
        <P><b>Read-only data.</b> Positions, rates and risk come from public chain data and the Hyperliquid API. No account, no email, and Amphora never stores your balances.</P>

        <H n="02">Amphora&apos;s own market, before launch</H>
        <P>Amphora&apos;s isolated lending market is written, tested and <b>not deployed</b>. Its deploy script refuses to run until an independent review is done. What is already in place:</P>
        <ul style={{ margin: "0 0 16px", paddingLeft: 20, fontSize: 16, lineHeight: 1.8, color: "var(--ink-2)" }}>
          <li>Stateful fuzzing: thousands of random supplies, borrows, liquidations, price crashes, pauses and time jumps, with accounting invariants checked after every step.</li>
          <li>Static analysis with Slither; every finding in Amphora&apos;s code fixed.</li>
          <li>Exits that never pause: repay, withdraw and liquidations keep working when new activity is paused.</li>
          <li>Limits from order-book depth can only be lowered instantly; raising them waits 24 hours. LTV can never pass 70%.</li>
          <li>Immutable oracle, stale-price protection, two-step ownership, virtual shares against inflation attacks.</li>
        </ul>
        <div style={{ overflowX: "auto", margin: "0 0 16px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--muted)" }}><th style={{ padding: "8px 10px" }}>Role</th><th style={{ padding: "8px 10px" }}>Can</th><th style={{ padding: "8px 10px" }}>Cannot</th></tr></thead>
            <tbody>{roles.map(([r, c, x]) => <tr key={r} style={{ borderTop: "1px solid var(--line)", verticalAlign: "top" }}><td style={{ padding: "10px", fontWeight: 600 }}>{r}</td><td style={{ padding: "10px", color: "var(--ink-2)" }}>{c}</td><td style={{ padding: "10px", color: "var(--ink-2)" }}>{x}</td></tr>)}</tbody>
          </table>
        </div>
        <a href={AUDIT} target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ minHeight: 46 }}>Read the audit readiness pack <Icon name="ext" size={15} /></a>

        <H n="03">Report a vulnerability</H>
        <P>Found something? Report it privately on GitHub. Please don&apos;t open a public issue for anything that could put funds at risk. We acknowledge reports within 72 hours.</P>
        <ul style={{ margin: "0 0 16px", paddingLeft: 20, fontSize: 16, lineHeight: 1.8, color: "var(--ink-2)" }}>
          <li><b>In scope:</b> every contract in <a href={SCOPE} target="_blank" rel="noopener noreferrer">the audit scope</a> (loan mover, guards, auto-protect, stops, refinancers, auto-yield, rate orders, liquidators, risk oracle), the keepers that call them, the web app&apos;s transaction flows and the public APIs.</li>
          <li><b>Out of scope:</b> the protocols Amphora routes to, volume-based denial of service, social engineering.</li>
          <li><b>Rules:</b> test on your own accounts or local forks only; no disclosure before a fix ships. Good-faith research is welcome.</li>
          <li><b>Rewards:</b> {BOUNTY_LIVE ? "paid in USDC on HyperEVM once the fix ships, by severity:" : "the funded program opens with the first deployment of Amphora's own contracts. Until then, valid reports are credited publicly; the severity scale below is the one rewards will follow."}</li>
        </ul>
        <div style={{ overflowX: "auto", margin: "0 0 16px" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead><tr style={{ textAlign: "left", color: "var(--muted)" }}><th style={{ padding: "8px 10px" }}>Severity</th><th style={{ padding: "8px 10px" }}>Example</th><th style={{ padding: "8px 10px" }}>Reward</th></tr></thead>
            <tbody>{BOUNTY.map(([sev, ex, amt]) => <tr key={sev} style={{ borderTop: "1px solid var(--line)", verticalAlign: "top" }}><td style={{ padding: "10px", fontWeight: 600 }}>{sev}</td><td style={{ padding: "10px", color: "var(--ink-2)" }}>{ex}</td><td className="num" style={{ padding: "10px", whiteSpace: "nowrap" }}>{BOUNTY_LIVE ? amt : "at launch"}</td></tr>)}</tbody>
          </table>
        </div>
        <a href={REPORT} target="_blank" rel="noopener noreferrer" className="btn btn-dark" style={{ minHeight: 50 }}>Report privately on GitHub <Icon name="ext" size={15} /></a>
      </main>
    </div>
  );
}
