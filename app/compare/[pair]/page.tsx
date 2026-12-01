import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Logo } from "@/components/Logo";
import { Icon } from "@/components/Icon";
import { COLLS, LENDERS, PAIRS, compareData, parsePair, type Best, type LenderId, type Side } from "@/lib/compare";

export const revalidate = 300;
export const maxDuration = 60;
export const dynamicParams = false;
export function generateStaticParams() { return PAIRS.map((pair) => ({ pair })); }

const usd = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${Math.round(n)}`);
const apy = (b: Best) => (b ? `${b.apy.toFixed(2)}%` : "—");

export async function generateMetadata({ params }: { params: Promise<{ pair: string }> }): Promise<Metadata> {
  const p = parsePair((await params).pair);
  if (!p) return { title: "Not found" };
  const [a, b] = p.map((id) => LENDERS[id].name);
  return {
    title: `${a} vs ${b}: borrow rates, LTV and safety`,
    description: `${a} or ${b}? Live borrow rates against HYPE, BTC and ETH, max LTV, liquidity, safety grade and bad debt on HyperEVM, side by side. Updated every 5 minutes.`,
    alternates: { canonical: `/compare/${(await params).pair}` }
  };
}

function winner(a: Side, b: Side, c: (typeof COLLS)[number]): LenderId | null {
  const x = a.best[c], y = b.best[c];
  if (x?.open && !(y?.open)) return a.id;
  if (y?.open && !(x?.open)) return b.id;
  if (!x?.open || !y?.open) return null;
  return x.apy < y.apy ? a.id : y.apy < x.apy ? b.id : null;
}

export default async function Compare({ params }: { params: Promise<{ pair: string }> }) {
  const pair = (await params).pair;
  const p = parsePair(pair);
  if (!p) notFound();
  const data = await compareData();
  const [A, B] = [data[p[0]], data[p[1]]];
  const name = (id: LenderId) => LENDERS[id].name;
  const rows: [string, (s: Side) => React.ReactNode][] = [
    ["What it is", (s) => LENDERS[s.id].kind],
    ...COLLS.map((c) => [`Borrow against ${c}`, (s: Side) => { const x = s.best[c]; return x ? <><b className="num">{apy(x)}</b> <span style={{ color: "var(--muted)" }}>{x.asset} · max LTV {Math.round(x.maxLtv * 100)}%{x.open ? "" : " · closed"}</span></> : <span style={{ color: "var(--muted)" }}>not offered</span>; }] as [string, (s: Side) => React.ReactNode]),
    ["Biggest pool to borrow from", (s) => (s.liquidityUsd ? usd(s.liquidityUsd) : "—")],
    ["Safety grade", (s) => (s.grade ? <><b>{s.grade}</b> <span style={{ color: "var(--muted)" }}>{s.score}/100</span></> : <span style={{ color: "var(--muted)" }}>not graded</span>)],
    ["Bad debt now", (s) => (s.badDebtUsd == null ? "—" : s.badDebtUsd < 1 ? "none" : usd(s.badDebtUsd))]
  ];
  const wins = COLLS.map((c) => [c, winner(A, B, c)] as const);
  const others = PAIRS.filter((x) => x !== pair && (x.includes(p[0]) || x.includes(p[1]))).slice(0, 6);
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "40px 20px 100px" }}>
      <div className="label">Compare lenders · live</div>
      <h1 className="serif" style={{ margin: "6px 0 14px", fontSize: "clamp(40px, 6.5vw, 72px)", lineHeight: 0.98 }}>{name(A.id)} <em className="grad">vs</em> {name(B.id)}</h1>
      <p style={{ margin: 0, fontSize: 17, lineHeight: 1.65, color: "var(--ink-2)", maxWidth: 680 }}>
        Both lend on HyperEVM. Here is what each charges right now to borrow stablecoins against HYPE, BTC and ETH, how much you can borrow, and how safe each one looks. Numbers refresh every 5 minutes.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 24 }}>
        {wins.map(([c, w]) => (
          <div key={c} className="card" style={{ padding: "14px 16px" }}>
            <div className="label">Cheaper against {c}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, fontSize: 18, fontWeight: 650 }}>{w ? <><Logo name={name(w)} size={22} />{name(w)}</> : <span style={{ color: "var(--muted)", fontWeight: 500, fontSize: 15 }}>{A.best[c]?.open || B.best[c]?.open ? "Same rate" : "Neither is open"}</span>}</div>
          </div>
        ))}
      </div>

      {/* Side by side on every screen: each row is a label, then the two lenders in two columns. */}
      <div className="card" style={{ padding: 0, marginTop: 14 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, padding: "14px 16px" }}>
          {[A, B].map((s) => <span key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 650 }}><Logo name={name(s.id)} size={24} />{name(s.id)}</span>)}
        </div>
        {rows.map(([label, f]) => (
          <div key={label} style={{ borderTop: "1px solid var(--line)", padding: "12px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="label">{label}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, fontSize: 14, lineHeight: 1.45 }}>
              {[A, B].map((s) => <div key={s.id}>{f(s)}</div>)}
            </div>
          </div>
        ))}
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Cheapest open stablecoin loan (USDC, USDT0 or feUSD) per collateral. Grades and bad debt come from Amphora&apos;s on-chain reads; see <Link href="/docs/safety">how they are made</Link>. Not financial advice.</p>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 26 }}>
        <Link prefetch={false} href="/app/borrow" className="btn btn-dark">Race every lender for your loan <Icon name="arrow" size={16} /></Link>
        {[A, B].filter((s) => LENDERS[s.id].xray).map((s) => <Link key={s.id} href={`/lenders/${s.id}`} className="btn btn-ghost">{name(s.id)} X-ray</Link>)}
      </div>

      <h2 className="serif" style={{ margin: "48px 0 12px", fontSize: 30 }}>Other comparisons</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {others.map((x) => { const q = parsePair(x)!; return <Link key={x} href={`/compare/${x}`} className="pill pill-mod" style={{ textDecoration: "none" }}>{name(q[0])} vs {name(q[1])}</Link>; })}
        <Link href="/compare" className="pill pill-mod" style={{ textDecoration: "none" }}>All lenders</Link>
      </div>
    </main>
  );
}
