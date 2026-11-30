"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import type { Address } from "viem";
import { useRates, useRisk } from "./hooks";
import { Logo } from "../Logo";
import { Mark } from "../Mark";
import WalletButton from "./WalletButton";
import type { LenderPosition } from "@/lib/aave";
import type { ClearinghouseState } from "@/lib/hl";

const StressTest = dynamic(() => import("./StressTest"), { ssr: false });
const CombinedRisk = dynamic(() => import("./CombinedRisk"), { ssr: false });
const ExitCost = dynamic(() => import("./ExitCost"), { ssr: false });
const MyCascade = dynamic(() => import("./MyCascade"), { ssr: false });

const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n) >= 100 ? Math.round(Math.abs(n)).toLocaleString("en-US") : Math.abs(n).toFixed(2)}`;
const Z = "0x0000000000000000000000000000000000000000" as Address;

/**
 * A sample portfolio built from live prices and live rates, so a visitor can see what Amphora does before connecting.
 * Read-only: nothing here can sign; every action points to connecting a wallet.
 */
export default function DemoDashboard({ onExit }: { onExit: () => void }) {
  const risk = useRisk();
  const rates = useRates("HYPE", "USDC");
  const mids = Object.fromEntries((risk.data?.assets ?? []).map((a) => [a.coin, a.mid])) as Record<string, number>;
  const hype = mids.HYPE ?? 0, btc = mids.BTC ?? 0;
  const head = (
    <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", background: "var(--warn-bg)", color: "var(--warn-fg)" }}>
        <span style={{ fontSize: 14, lineHeight: 1.5 }}><b>Demo portfolio.</b> Made up positions, live prices and rates. Nothing here is a real wallet.</span>
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}><WalletButton /><button onClick={onExit} className="btn btn-ghost" style={{ minHeight: 40, padding: "0 14px", fontSize: 13 }}>Exit demo</button></span>
      </div>
  );
  if (!hype || !btc || !rates.data) return <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>{head}<div className="shim" style={{ height: 420, borderRadius: 22 }} /></div>;

  // Sample book: a HYPE loan on HyperLend, a BTC loan on HypurrFi, a HYPE perp short as a partial hedge, a USDC vault deposit.
  const hl = { qty: 400, debt: Math.round(400 * hype * 0.34) }, hf = { qty: 0.25, debt: Math.round(0.25 * btc * 0.45) };
  const positions: LenderPosition[] = [
    { id: "hyperlend", name: "HyperLend", url: "", collateralUsd: hl.qty * hype, debtUsd: hl.debt, availableUsd: 0, liqThreshold: 0.75, healthFactor: (hl.qty * hype * 0.75) / hl.debt, supplied: [{ symbol: "WHYPE", amount: hl.qty, collateral: true, address: Z, decimals: 18 }], borrowed: [{ symbol: "USDC", amount: hl.debt, address: Z, decimals: 6 }] },
    { id: "hypurrfi", name: "HypurrFi", url: "", collateralUsd: hf.qty * btc, debtUsd: hf.debt, availableUsd: 0, liqThreshold: 0.78, healthFactor: (hf.qty * btc * 0.78) / hf.debt, supplied: [{ symbol: "BTC", amount: hf.qty, collateral: true, address: Z, decimals: 8 }], borrowed: [{ symbol: "USDT0", amount: hf.debt, address: Z, decimals: 6 }] }
  ];
  const short = 150, entry = hype * 1.04;
  const perps: ClearinghouseState = {
    marginSummary: { accountValue: String(short * hype * 0.35), totalNtlPos: String(short * hype) },
    assetPositions: [{ position: { coin: "HYPE", szi: String(-short), entryPx: String(entry), positionValue: String(short * hype), unrealizedPnl: String(short * (entry - hype)), liquidationPx: String(hype * 2.4), leverage: { type: "cross", value: 3 } } }]
  };
  const vault = 5000;
  const quotes = rates.data.quotes.filter((q) => q.open);
  const cur = quotes.find((q) => q.lender.id === "hyperlend") ?? quotes.at(-1);
  const best = quotes[0];
  const vaultApy = 5.5;
  const monthly = (vault * vaultApy / 100 - hl.debt * (cur?.borrowApy ?? 0) / 100 - hf.debt * 0.06) / 12;
  const saving = cur && best && best.lender.id !== cur.lender.id ? (hl.debt * (cur.borrowApy - best.borrowApy)) / 100 : 0;
  const worth = positions.reduce((a, p) => a + p.collateralUsd - p.debtUsd, 0) + Number(perps.marginSummary.accountValue) + vault;
  const card: React.CSSProperties = { padding: 14, display: "flex", alignItems: "center", gap: 12 };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {head}
      <div style={{ position: "relative", overflow: "hidden", background: "#14213D", color: "#fff", borderRadius: 28, padding: 22, display: "flex", justifyContent: "space-between", gap: 12 }}>
        <div className="blob" style={{ width: 200, height: 200, right: -70, top: -80, background: "conic-gradient(from 200deg, #22B39A, #8C82FF, #22B39A)", opacity: 0.5 }} />
        <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 12 }}>
          <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>Tracked value</div><div className="num" style={{ fontSize: 34, fontWeight: 600 }}>{usd(worth)}</div></div>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
            <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>Loans</div><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>2 · {usd(hl.debt + hf.debt)}</div></div>
            <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>Net interest</div><div className="num" style={{ fontSize: 16, fontWeight: 600, color: monthly >= 0 ? "var(--foam)" : "#F59A7E" }}>{usd(monthly)}/mo</div></div>
            <div><div style={{ fontSize: 12, color: "#A9B4CC" }}>Hyperliquid</div><div className="num" style={{ fontSize: 16, fontWeight: 600 }}>{short} HYPE short</div></div>
          </div>
        </div>
        <div className="float" style={{ position: "relative", textAlign: "center" }}><Mark size={80} id="demo" level={60} /><div style={{ fontSize: 12, color: "var(--foam)", fontWeight: 600, marginTop: 4 }}>Partly hedged</div></div>
      </div>

      {saving > 1 && best && cur && (
        <div className="card" style={{ ...card, background: "var(--ok-bg)" }}>
          <Logo name={best.lender.name} size={32} />
          <div style={{ flexGrow: 1, fontSize: 14, lineHeight: 1.5 }}><b>Refinance:</b> the HyperLend loan costs {cur.borrowApy.toFixed(2)}%; {best.lender.name} is {best.borrowApy.toFixed(2)}% right now. Moving it saves about <b>{usd(saving)} a year</b>, in one guided flow.</div>
        </div>
      )}

      <div className="label">Loans across lenders</div>
      {positions.map((p) => (
        <div key={p.id} className="card" style={card}>
          <Logo name={p.name} size={36} />
          <div style={{ flexGrow: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{p.name} · {p.supplied[0].amount} {p.supplied[0].symbol.replace(/^W|^U/, "")} → {usd(p.debtUsd)} {p.borrowed[0].symbol}</div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>Repay, add collateral, repay with collateral or swap collateral from here once connected</div>
          </div>
          <span className={`pill ${p.healthFactor! >= 1.5 ? "pill-deep" : p.healthFactor! >= 1.2 ? "pill-thin" : "pill-none"}`}>Health {p.healthFactor!.toFixed(2)}</span>
        </div>
      ))}
      <div className="card" style={card}>
        <Logo name="Morpho" size={36} />
        <div style={{ flexGrow: 1 }}><div style={{ fontSize: 16, fontWeight: 600 }}>Earn · {usd(vault)} USDC in a Morpho vault</div><div style={{ fontSize: 12, color: "var(--muted)" }}>Amphora shows when a better vault opens up and moves it in one flow</div></div>
        <span className="num" style={{ fontWeight: 600, color: "var(--aqua-deep)" }}>~{vaultApy}%</span>
      </div>

      <CombinedRisk perps={perps} mids={mids} positions={positions} />
      <StressTest positions={positions} mids={mids} />
      <ExitCost positions={positions} mids={mids} />
      <MyCascade positions={positions} mids={mids} />

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="label">What an alert looks like</div>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: 12, borderRadius: 16, background: "var(--surface-2)" }}>
          <Mark size={34} id="demo-n" level={70} />
          <div style={{ fontSize: 14, lineHeight: 1.45 }}><b>HyperLend: health 1.28</b><div style={{ color: "var(--ink-2)" }}>Below your 1.3 alert. Tap to repay or add collateral.</div></div>
        </div>
        <span style={{ fontSize: 13, color: "var(--muted)" }}>Checked every 5 minutes across HyperLend, HypurrFi, Felix and Morpho. Tapping it opens the fix.</span>
      </div>

      <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 15 }}><b>Ready with your own positions?</b> <span style={{ color: "var(--ink-2)" }}>Read straight from the chain; nothing moves until you sign.</span></div>
        <span style={{ display: "flex", gap: 8 }}><WalletButton /><Link prefetch={false} href="/app/borrow" className="btn btn-ghost" style={{ minHeight: 46, padding: "0 18px" }}>Compare rates</Link></span>
      </div>
    </div>
  );
}
