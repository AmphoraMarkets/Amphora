"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount, useBalance, useChainId, usePublicClient, useSwitchChain } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatEther } from "viem";
import { PageTitle } from "@/components/app/ui";
import WalletButton from "@/components/app/WalletButton";
import { useRates, useRisk } from "@/components/app/hooks";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { elysium, hyperEvm } from "@/lib/chains";
import { erc20Abi } from "@/lib/aave";
import { KINETIQ } from "@/lib/kinetiq";
import { pct } from "@/lib/format";

function Step({ n, title, done, children, optional }: { n: number; title: string; done: boolean; children: React.ReactNode; optional?: boolean }) {
  return (
    <div className="card rise" style={{ display: "flex", gap: 14, alignItems: "flex-start", boxShadow: done ? "inset 0 0 0 2px #22B39A" : undefined }}>
      <span aria-hidden style={{ flexShrink: 0, width: 36, height: 36, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, background: done ? "#22B39A" : "var(--navy)", color: "#fff" }}>{done ? "✓" : n}</span>
      <div style={{ flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div style={{ fontSize: 17, fontWeight: 600 }}>{title}</div>
          {done && <span className="pill pill-deep">Done</span>}
          {optional && !done && <span className="pill pill-mod">Optional</span>}
        </div>
        {children}
      </div>
    </div>
  );
}

const P = ({ children }: { children: React.ReactNode }) => <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>{children}</p>;

export default function Start() {
  const { address, isConnected, connector } = useAccount();
  const chainId = useChainId();
  const { switchChainAsync } = useSwitchChain();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const [mounted, setMounted] = useState(false);
  const [added, setAdded] = useState<Record<number, boolean>>({});
  useEffect(() => setMounted(true), []);
  const evm = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address } });
  const ely = useBalance({ address, chainId: elysium.id, query: { enabled: !!address } });
  const loans = useQuery({ queryKey: ["loans", address], enabled: !!address, queryFn: async () => (await (await fetch(`/api/lenders?user=${address}`)).json()) as { positions: unknown[]; felix: unknown[] } });
  const kh = useQuery({ queryKey: ["khype-bal", address], enabled: !!address && !!client, queryFn: async () => Number(formatEther(await client!.readContract({ address: KINETIQ.kHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address!] }))) });
  const rates = useRates("HYPE", "USDC");
  const risk = useRisk();
  const stake = useQuery({ queryKey: ["kinetiq"], queryFn: async () => (await (await fetch("/api/kinetiq")).json()) as { apy: number | null } });

  const hypeEvm = Number(formatEther(evm.data?.value ?? 0n));
  const s1 = mounted && isConnected;
  const s2 = s1 && hypeEvm >= 0.05;
  const ready = (id: number) => s1 && (added[id] || chainId === id);
  const s3 = ready(hyperEvm.id) && (ready(elysium.id) || (ely.data?.value ?? 0n) > 0n);
  const s4 = s1 && (((loans.data?.positions?.length ?? 0) + (loans.data?.felix?.length ?? 0)) > 0 || (kh.data ?? 0) > 0);
  const s5 = s1 && (ely.data?.value ?? 0n) > 0n;
  const done = [s1, s2, s3, s4].filter(Boolean).length;
  const best = rates.data?.quotes.find((q) => q.open !== false);
  const funding = risk.data?.assets.find((a) => a.coin === "HYPE")?.fundingApr;

  async function addNet(id: number) {
    try { await switchChainAsync({ chainId: id }); setAdded((a) => ({ ...a, [id]: true })); } catch {}
  }

  useEffect(() => { if (mounted && done === 4) try { localStorage.setItem("amphora-onboarded", "1"); } catch {} }, [mounted, done]);

  return (
    <div style={{ maxWidth: 680, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <PageTitle eyebrow="New here?" title="Start here" sub="Four steps from zero to your first loan, stake or hedge. Each one ticks itself off when your wallet shows it's done." />
      <div aria-label={`${done} of 4 steps done`} style={{ display: "flex", gap: 6 }}>
        {[0, 1, 2, 3].map((i) => <div key={i} style={{ flex: 1, height: 6, borderRadius: 3, background: i < done ? "#22B39A" : "var(--line)", transition: "background .4s" }} />)}
      </div>

      <Step n={1} title="Connect a wallet" done={s1}>
        <P>Any browser wallet works: Rabby, MetaMask, OKX and others. Amphora never holds your funds; every action is signed by you.</P>
        {!s1 && mounted && <div><WalletButton /></div>}
        {s1 && <P>Connected as <span className="num">{address?.slice(0, 6)}…{address?.slice(-4)}</span>{connector?.name ? ` with ${connector.name}` : ""}.</P>}
      </Step>

      <Step n={2} title="Get HYPE on HyperEVM" done={s2}>
        <P>HYPE pays gas on HyperEVM and Elysium. Pick whichever route fits you:</P>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.7, color: "var(--ink-2)" }}>
          <li><b>Already on Hyperliquid:</b> Portfolio → Transfer → move HYPE from Core to EVM. It arrives in seconds.</li>
          <li><b>From an exchange:</b> withdraw HYPE and choose the <b>HyperEVM</b> network, to the wallet you connected.</li>
          <li><b>Holding other tokens on HyperEVM:</b> swap them for HYPE right here.</li>
        </ul>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a href="https://app.hyperliquid.xyz/portfolio" target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ minHeight: 44, fontSize: 14 }}>Open Hyperliquid <Icon name="ext" size={14} /></a>
          <Link prefetch={false} href="/app/swap?to=HYPE" className="btn btn-ghost" style={{ minHeight: 44, fontSize: 14 }}>Swap for HYPE</Link>
        </div>
        {s1 && <P>Your HyperEVM balance: <b className="num">{hypeEvm.toLocaleString(undefined, { maximumFractionDigits: 4 })} HYPE</b>{!s2 ? ". Keep at least 0.05 HYPE for gas." : "."}</P>}
      </Step>

      <Step n={3} title="Add HyperEVM and Elysium to your wallet" done={s3}>
        <P>One tap each. Your wallet asks to add the network the first time.</P>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {[[hyperEvm.id, "HyperEVM", "HyperEVM"], [elysium.id, "Elysium", "Kinetiq"]].map(([id, name, logo]) => (
            <button key={id} onClick={() => addNet(id as number)} disabled={!s1} className={ready(id as number) ? "btn btn-ghost" : "btn btn-dark"} style={{ minHeight: 44, fontSize: 14, gap: 8 }}>
              <Logo name={logo as string} size={20} />{ready(id as number) ? `${name} ready` : `Add ${name}`}
            </button>
          ))}
        </div>
      </Step>

      <Step n={4} title="Make your first move" done={s4}>
        <P>Pick one. You can always unwind it from the Dashboard.</P>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
          {[
            ["/app/borrow", "Borrow USDC", best ? `from ${pct(best.borrowApy / 100, 2)} on ${best.lender.name}` : "cheapest lender, live", "borrow"],
            ["/app/earn", "Stake to kHYPE", stake.data?.apy != null ? `${pct(stake.data.apy / 100, 2)} staking APY` : "Kinetiq staking", "earn"],
            ["/app/earn", "Hedge HYPE funding", funding != null ? `${pct(funding, 1)} APR right now` : "delta-neutral", "layers"]
          ].map(([href, t, sub, ic]) => (
            <Link prefetch={false} key={t} href={href} className="card lift" style={{ padding: 14, textDecoration: "none", color: "inherit", display: "flex", flexDirection: "column", gap: 6, background: "var(--surface-3)" }}>
              <span style={{ width: 36, height: 36, borderRadius: 10, background: "var(--hero)", color: "var(--foam)", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name={ic} size={18} /></span>
              <span style={{ fontWeight: 600 }}>{t}</span>
              <span className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{sub}</span>
            </Link>
          ))}
        </div>
      </Step>

      <Step n={5} title="Try Elysium" done={s5} optional>
        <P>Bridge some HYPE to Elysium, Kinetiq&apos;s fast Hyperliquid L2, and explore its tokens. Deposits arrive in minutes.</P>
        <div><Link prefetch={false} href="/app/elysium" className="btn btn-ghost" style={{ minHeight: 44, fontSize: 14 }}>Open the bridge <Icon name="arrow" size={14} /></Link></div>
      </Step>

      {done === 4 && <div className="card" style={{ textAlign: "center", fontSize: 15 }}>You&apos;re set. <Link prefetch={false} href="/app" style={{ color: "var(--aqua-deep)", fontWeight: 600 }}>Go to your Dashboard</Link></div>}
    </div>
  );
}
