import type { Metadata } from "next";
import Link from "next/link";
import { Mark, Wordmark } from "@/components/Mark";
import { SafeAppUrl } from "@/components/SafeAppUrl";

export const metadata: Metadata = {
  title: "Amphora for Safe",
  description: "Run Amphora as a Safe App: borrow, lend, swap debt and move loans on HyperEVM from a multisig, with every step bundled into one Safe transaction.",
  alternates: { canonical: "/safe" }
};

const steps = [
  ["Open your Safe", "Go to your Safe on HyperEVM in Safe{Wallet} (app.safe.global) or Den."],
  ["Add a custom app", "Apps → My custom apps → Add custom Safe App, and paste the address below. Safe reads Amphora's manifest and shows the app."],
  ["Use it like the normal app", "Amphora connects the Safe on its own: no wallet picker. Approve, supply, borrow, debt swap or a loan move become one Safe transaction with all the steps inside."],
  ["Sign and execute", "Your co-signers confirm in Safe as usual. The step list in Amphora waits until the Safe transaction is executed on-chain."]
];

export default function SafePage() {
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "28px 20px 80px", display: "flex", flexDirection: "column", gap: 14 }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={26} id="sf" /><Wordmark size={22} /></Link>
      <div>
        <div className="label">Treasuries · Safe App</div>
        <h1 className="serif" style={{ margin: "4px 0 0", fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.04 }}>Amphora inside your Safe.</h1>
        <p style={{ margin: "10px 0 0", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>For DAOs, funds and teams that hold assets in a multisig. Every Amphora flow works from a Safe, and multi-step actions are bundled so the signers approve once.</p>
      </div>
      <SafeAppUrl />
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {steps.map(([h, b], i) => (
          <div key={h} style={{ display: "flex", gap: 12 }}>
            <span className="num" style={{ flex: "none", width: 26, height: 26, borderRadius: 99, background: "var(--surface-2)", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 600 }}>{i + 1}</span>
            <div><div style={{ fontWeight: 600 }}>{h}</div><div style={{ fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>{b}</div></div>
          </div>
        ))}
      </div>
      <div className="card" style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>
        Amphora only lets Safe{"{"}Wallet{"}"} and Den frame the app, and the contracts it calls are the same as in the normal app: open source and listed on <Link href="/security">Security</Link>. For treasury reporting, see <Link href="/treasury">Treasury mode</Link>.
      </div>
    </main>
  );
}
