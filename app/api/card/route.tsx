import { ImageResponse } from "next/og";
import { hlSummary } from "@/lib/historyData";
import { loadCoin } from "@/lib/riskdata";
import { markDataUri, ogFonts } from "@/lib/ogKit";
import { SITE } from "@/lib/site";

const W = 1200, H = 630;
const money = (n: number) => `${n < 0 ? "−" : "+"}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 })}`;
const compact = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(0)}`);
const host = SITE.replace(/^https?:\/\//, "");

function Frame({ eyebrow, children, footer }: { eyebrow: string; children: React.ReactNode; footer: string }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "56px 68px", position: "relative", fontFamily: "Sans", background: "linear-gradient(140deg, #0E1B2E 0%, #12304A 55%, #1B4F5A 100%)", color: "#F7FAFA" }}>
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} style={{ position: "absolute", left: 0, right: 0, top: 470 + i * 13, height: 2, background: `rgba(${92 + i * 6},${220 - i * 6},${210 + i * 3},${0.1 + i * 0.03})`, display: "flex" }} />
      ))}
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={40} height={49} src={markDataUri()} />
        <div style={{ display: "flex", fontSize: 30, fontWeight: 800, letterSpacing: -1 }}>amphora<span style={{ color: "#5FD4C0" }}>.</span></div>
        <div style={{ display: "flex", marginLeft: 16, fontSize: 20, color: "#9FB3C8", letterSpacing: 3, textTransform: "uppercase", fontFamily: "Mono" }}>{eyebrow}</div>
      </div>
      <div style={{ position: "absolute", right: 60, top: 110, width: 380, height: 420, borderRadius: 999, background: "radial-gradient(circle, rgba(95,212,192,0.35), rgba(95,212,192,0) 68%)", display: "flex" }} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt="" width={250} height={304} src={markDataUri()} style={{ position: "absolute", right: 125, top: 160, opacity: 0.95 }} />
      {children}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: "#9FB3C8" }}><span>{footer}</span><span style={{ color: "#5FD4C0" }}>{host}</span></div>
    </div>
  );
}

const Stat = ({ label, value, color }: { label: string; value: string; color?: string }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "12px 20px", borderRadius: 18, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.12)", minWidth: 220 }}>
    <span style={{ fontSize: 20, color: "#9FB3C8" }}>{label}</span>
    <span style={{ fontSize: 34, fontWeight: 800, color: color ?? "#F7FAFA" }}>{value}</span>
  </div>
);

/** Share images: ?t=pnl&user=0x…&days=30, ?t=market&coin=HYPE, or ?t=plan&collateral=HYPE&borrow=USDC&amount=100&ltv=35. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const fonts = await ogFonts();
  const t = p.get("t");
  if (t === "pnl") {
    const user = p.get("user") ?? "";
    const days = Math.min(90, Math.max(1, Number(p.get("days") ?? 30)));
    if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return new Response("Bad address", { status: 400 });
    const s = await hlSummary(user as `0x${string}`, days).catch(() => null);
    const net = s ? s.realizedPnl + s.funding - s.fees : 0;
    const good = net >= 0;
    return new ImageResponse(
      (
        <Frame eyebrow={`Last ${days} days`} footer={`${user.slice(0, 6)}…${user.slice(-4)} · Hyperliquid`}>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", fontFamily: "Mono", fontSize: 26, letterSpacing: 4, textTransform: "uppercase", color: "#C9D6E3" }}>{good ? "Net result" : "Net result, honestly"}</div>
            <div style={{ display: "flex", fontSize: 120, fontWeight: 800, letterSpacing: -5, lineHeight: 1, color: good ? "#5FD4C0" : "#F59A7E" }}>{money(net)}</div>
            <div style={{ display: "flex", gap: 16 }}>
              <Stat label="Trading PnL" value={money(s?.realizedPnl ?? 0)} color={(s?.realizedPnl ?? 0) >= 0 ? "#5FD4C0" : "#F59A7E"} />
              <Stat label="Funding" value={money(s?.funding ?? 0)} color={(s?.funding ?? 0) >= 0 ? "#5FD4C0" : "#F59A7E"} />
              <Stat label="Volume" value={compact(s?.volumeUsd ?? 0)} />
            </div>
          </div>
        </Frame>
      ),
      { width: W, height: H, fonts, headers: { "cache-control": "public, s-maxage=300, stale-while-revalidate=600" } }
    );
  }
  if (t === "market") {
    const coin = (p.get("coin") ?? "HYPE").toUpperCase().slice(0, 20);
    const r = await loadCoin(coin).catch(() => null);
    if (!r) return new Response("Unknown market", { status: 404 });
    const d2 = r.depth.find((d) => d.band === 0.02)?.bidUsd ?? 0;
    return new ImageResponse(
      (
        <Frame eyebrow="Safe LTV, live" footer="From live HyperCore order-book depth">
          <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", fontFamily: "Serif", fontSize: 76, lineHeight: 1, letterSpacing: -3 }}>{r.coin}</div>
              <div style={{ display: "flex", fontSize: 150, fontWeight: 800, letterSpacing: -7, lineHeight: 1, color: "#5FD4C0" }}>{r.safeLtv ? `${Math.round(r.safeLtv * 100)}%` : "n/a"}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <Stat label="Tier" value={r.tier} />
              <Stat label="Bids within 2%" value={compact(d2)} />
              <Stat label="Price" value={`$${r.mid >= 100 ? r.mid.toLocaleString("en-US", { maximumFractionDigits: 0 }) : r.mid.toFixed(r.mid >= 1 ? 2 : 4)}`} />
            </div>
          </div>
        </Frame>
      ),
      { width: W, height: H, fonts, headers: { "cache-control": "public, s-maxage=120, stale-while-revalidate=600" } }
    );
  }
  if (t === "plan") {
    // A borrow plan from /app/borrow: collateral, amount, LTV and the cheapest open lender right now.
    const COLL: Record<string, { coin: string; haircut: number }> = { HYPE: { coin: "HYPE", haircut: 1 }, kHYPE: { coin: "HYPE", haircut: 0.9 }, BTC: { coin: "BTC", haircut: 1 }, ETH: { coin: "ETH", haircut: 1 } };
    const c = p.get("collateral") ?? "HYPE", b = p.get("borrow") ?? "USDC";
    const amount = Number(p.get("amount")), ltv = Number(p.get("ltv"));
    if (!COLL[c] || !["USDC", "USDT0", "feUSD"].includes(b) || !(amount > 0) || !(ltv >= 5 && ltv <= 80)) return new Response("Bad plan", { status: 400 });
    const [r, rates] = await Promise.all([
      loadCoin(COLL[c].coin).catch(() => null),
      fetch(`${new URL(req.url).origin}/api/rates?collateral=${c}&borrow=${b}`).then((x) => x.json()).catch(() => null) as Promise<{ quotes?: { lender: { name: string }; borrowApy: number; maxLtv: number; open?: boolean }[] } | null>
    ]);
    if (!r) return new Response("No price", { status: 503 });
    const coll = amount * r.mid, debt = (coll * ltv) / 100;
    const safe = r.safeLtv * COLL[c].haircut, liq = r.liqThreshold * COLL[c].haircut;
    const best = (rates?.quotes ?? []).filter((q) => q.open !== false && ltv / 100 <= q.maxLtv).sort((a, z) => a.borrowApy - z.borrowApy)[0];
    const liqPx = liq ? debt / (amount * liq) : 0;
    const within = ltv / 100 <= safe;
    const amt = amount >= 1000 ? amount.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(+amount.toPrecision(4));
    return new ImageResponse(
      (
        <Frame eyebrow="Borrow plan" footer={within ? "Inside Amphora's safe limit from live depth" : "Above Amphora's safe limit for this market"}>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 22, fontFamily: "Serif", letterSpacing: -3, lineHeight: 1 }}>
              <span style={{ display: "flex", fontSize: 72 }}>{amt} {c}</span><span style={{ display: "flex", fontSize: 56, color: "#9FB3C8" }}>→</span>
            </div>
            <div style={{ display: "flex", fontSize: 112, fontWeight: 800, letterSpacing: -5, lineHeight: 1, color: "#5FD4C0" }}>{compact(debt).replace("$", "")} {b}</div>
            <div style={{ display: "flex", gap: 12 }}>
              <Stat label="LTV" value={`${Math.round(ltv)}% · safe ${Math.round(safe * 100)}%`} color={within ? "#5FD4C0" : "#F59A7E"} />
              <Stat label={best ? `Best · ${best.lender.name}` : "Best rate"} value={best ? `${best.borrowApy.toFixed(2)}%` : "—"} />
              <Stat label="Liquidation price" value={liqPx ? `$${liqPx >= 100 ? Math.round(liqPx).toLocaleString("en-US") : liqPx.toFixed(2)}` : "—"} />
            </div>
          </div>
        </Frame>
      ),
      { width: W, height: H, fonts, headers: { "cache-control": "public, s-maxage=120, stale-while-revalidate=600" } }
    );
  }
  return new Response("Unknown card", { status: 400 });
}
