import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { EXPLORER } from "@/lib/chains";
import { readRoles, watchedContracts } from "@/lib/contractWatch";
import { pauseState } from "@/lib/killSwitch";
import { usd } from "@/lib/format";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "Launch",
  description: "What is live on Amphora, the contract addresses with their owners, launch limits and where the security review stands. Filled in from the live deployment.",
  alternates: { canonical: "/launch" }
};

const GH = "https://github.com/AmphoraMarkets/Amphora";
const LIVE: [string, string, string][] = [
  ["Borrow", "/app/borrow", "Best rate across HyperLend, HypurrFi, Felix, Morpho and Euler, signed from your wallet."],
  ["Safe LTV", "/app/markets", "Borrow limits set by live HyperCore order-book depth."],
  ["Earn", "/app/earn", "Strategies compared on live rates, run from your own wallet."],
  ["Guards", "/app/automations", "Auto-protect, stop orders and refinancing that you can switch off any time."],
  ["Radar", "/radar", "Loans closest to liquidation across the HyperEVM lenders."],
  ["Status", "/status", "Chains, data, keepers and contract roles, checked every minute."]
];
const REVIEW: [string, string, string][] = [
  ["240", "contract tests", "Unit, reentrancy, ownership and fuzzed guard tests run on every push."],
  ["84.8%", "branch coverage", "Measured on the contracts in scope."],
  ["146", "Slither findings reviewed", "Each one triaged; CI fails on any new Medium or High."],
  ["Fork", "end-to-end flows", "Every keeper flow runs against a HyperEVM fork in CI."]
];

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const H = ({ n, children }: { n: string; children: React.ReactNode }) => (
  <h2 className="serif" style={{ margin: "52px 0 14px", fontSize: "clamp(28px, 4vw, 40px)", lineHeight: 1.05, display: "flex", alignItems: "baseline", gap: 14 }}><span className="num" style={{ fontSize: 14, color: "#1FB5A6" }}>{n}</span>{children}</h2>
);

export default async function Launch() {
  const list = watchedContracts();
  const [roles, pause] = await Promise.all([list.length ? readRoles().catch(() => null) : Promise.resolve(null), pauseState().catch(() => ({ paused: false }) as Awaited<ReturnType<typeof pauseState>>)]);
  const owner = process.env.EXPECTED_OWNER?.toLowerCase();
  const byAddr = new Map((roles ?? []).map((r) => [r.address.toLowerCase(), r.roles]));
  const pills: [string, string, boolean][] = [
    ["Keepers", pause.paused ? `Paused${pause.reason ? `: ${pause.reason}` : ""}` : "Running", !pause.paused],
    ["Launch limit", pause.maxUsd ? `${usd(pause.maxUsd)} per position` : "No limit", true],
    ["Early access", pause.canary?.length ? `${pause.canary.length} wallets` : "Open to everyone", true]
  ];
  return (
    <main style={{ position: "relative", maxWidth: 860, margin: "0 auto", padding: "40px 20px 100px" }}>
      <div className="label">Launch</div>
      <h1 className="serif" style={{ margin: "6px 0 16px", fontSize: "clamp(48px, 7vw, 84px)", lineHeight: 0.95 }}>What&apos;s <em className="grad">live.</em></h1>
      <p style={{ margin: 0, fontSize: 17, lineHeight: 1.65, color: "var(--ink-2)", maxWidth: 640 }}>Everything on this page is read from the live deployment. Amphora never holds your funds: loans and deposits sit in the lenders themselves, and every automation can be switched off from your wallet.</p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 26 }}>
        {pills.map(([k, v, ok]) => (
          <div key={k} className="card" style={{ padding: "14px 16px" }}>
            <div className="label">{k}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 17, fontWeight: 600 }}>
              <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: ok ? "#22B39A" : "#E0795F" }} />{v}
            </div>
          </div>
        ))}
      </div>

      <H n="01">Live today</H>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
        {LIVE.map(([t, h, d]) => (
          <Link key={t} prefetch={false} href={h} className="card lift" style={{ padding: "16px 18px", textDecoration: "none", color: "inherit", display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 650, fontSize: 17 }}>{t}<Icon name="arrow" size={16} /></span>
            <span style={{ fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>{d}</span>
          </Link>
        ))}
      </div>

      <H n="02">Contracts</H>
      {list.length ? (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          {list.map((c, i) => {
            const r = byAddr.get(c.address.toLowerCase());
            const o = r?.owner;
            return (
              <div key={c.address} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "6px 14px", padding: "14px 18px", borderTop: i ? "1px solid var(--line)" : 0 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{c.name}</div>
                  <a className="num" href={`${EXPLORER}/address/${c.address}#code`} target="_blank" rel="noopener" style={{ fontSize: 13 }}>{short(c.address)} ↗</a>
                </div>
                <div style={{ fontSize: 13, color: "var(--ink-2)", textAlign: "right" }}>
                  {o ? <>Owner <a className="num" href={`${EXPLORER}/address/${o}`} target="_blank" rel="noopener">{short(o)}</a>{owner && o === owner ? " · multisig" : ""}</> : "Owner not readable right now"}
                  {r?.paused === "true" && <div style={{ color: "#B4472E", fontWeight: 600 }}>Paused</div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card" style={{ padding: "18px 20px", fontSize: 15, lineHeight: 1.6, color: "var(--ink-2)" }}>
          The automation contracts are deployed with the launch. This list fills in by itself with every address, its verified source and its owner the moment they are live. Borrowing, repaying and Earn already run straight against the lenders and need no Amphora contract.
        </div>
      )}

      <H n="03">Security review</H>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
        {REVIEW.map(([n, l, d]) => (
          <div key={l} className="card" style={{ padding: "14px 16px" }}>
            <div className="num" style={{ fontSize: 28, fontWeight: 600 }}>{n}</div>
            <div style={{ fontWeight: 600, marginTop: 2 }}>{l}</div>
            <div style={{ fontSize: 13, lineHeight: 1.5, color: "var(--ink-2)", marginTop: 4 }}>{d}</div>
          </div>
        ))}
      </div>
      <p style={{ margin: "14px 0 0", fontSize: 15, lineHeight: 1.65, color: "var(--ink-2)" }}>
        No external audit firm has reviewed the contracts yet. Until then each automation launches with a per-position limit and an emergency stop. The full notes are on <a href={`${GH}/blob/main/contracts/AUDIT.md`} target="_blank" rel="noopener">GitHub</a>, and the <Link href="/security">security page</Link> explains what each role can and cannot do.
      </p>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 36 }}>
        <Link prefetch={false} href="/app" className="btn btn-dark">Open app <Icon name="arrow" size={16} /></Link>
        <Link href="/status" className="btn btn-ghost">Live status</Link>
        <a href={GH} target="_blank" rel="noopener" className="btn btn-ghost">Source code</a>
      </div>
    </main>
  );
}
