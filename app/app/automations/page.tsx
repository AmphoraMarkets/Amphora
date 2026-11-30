"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { parseAbi } from "viem";
import { PageTitle } from "@/components/app/ui";
import { Notice, StepList } from "@/components/app/Sheet";
import { useSteps } from "@/components/app/useSteps";
import WalletButton from "@/components/app/WalletButton";
import type { Automation, OffCall } from "@/lib/automations";

const call = (c: OffCall) => ({
  address: c.address, abi: parseAbi([c.sig]), functionName: c.fn,
  args: c.args.map((a) => (typeof a === "string" && /^\d+$/.test(a) ? BigInt(a) : a))
}) as never;

/** One place for everything Amphora's keepers may do for this wallet, read live from the chain, each with an off switch. */
export default function Automations() {
  const { address, isConnected } = useAccount();
  const tx = useSteps(undefined, "other");
  const q = useQuery({ queryKey: ["automations", address], enabled: !!address, queryFn: async () => (await (await fetch(`/api/automations?user=${address}`)).json()) as { automations?: Automation[]; error?: string } });
  const list = q.data?.automations ?? [];
  const limits = useQuery({ queryKey: ["keeper-limits", address], enabled: !!address, queryFn: async () => (await (await fetch(`/api/keeper-limits?user=${address}`)).json()) as { paused?: boolean; maxUsd?: number | null } });

  async function off(items: Automation[]) {
    const plan = items.flatMap((a) => a.off.map((_, i) => ({ key: `${a.id}:${i}`, label: `Turn off: ${a.kind} · ${a.title}` })));
    await tx.run(plan, async ({ send }) => { for (const a of items) for (const [i, c] of a.off.entries()) await send(`${a.id}:${i}`, call(c)); }, () => 0, { batch: true });
    q.refetch();
  }

  return (
    <div style={{ maxWidth: 720, display: "flex", flexDirection: "column", gap: 12 }}>
      <PageTitle eyebrow="Automation" title="Your automations" sub="Everything Amphora's keepers may do for this wallet, read live from the chain, with the limits you set. Turn any of it off in one tap." />
      {limits.data?.paused && <Notice tone="warn">Keepers are paused right now: they check positions but do not act.</Notice>}
      {!!limits.data?.maxUsd && <Notice tone="warn">Launch period: keepers act on positions up to ${limits.data.maxUsd.toLocaleString("en-US")}.</Notice>}
      {!isConnected ? <WalletButton /> : q.isLoading ? <div className="card" style={{ fontSize: 14, color: "var(--muted)" }}>Reading your settings…</div> : q.data?.error ? <Notice tone="error">{q.data.error}</Notice> : !list.length ? (
        <div className="card" style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>No automation is on. Set one up from a loan&apos;s menu on the <Link prefetch={false} href="/app">Dashboard</Link> (protect, stop-loss, auto-refinance), from <Link prefetch={false} href="/app/earn">Earn</Link> (auto-yield, auto-repay) or with a rate order on <Link prefetch={false} href="/app/borrow">Borrow</Link>.</div>
      ) : (
        <>
          {list.map((a) => (
            <div key={a.id} className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "14px 16px" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>{a.kind}</div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{a.title}</div>
                <div style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.5 }}>{a.detail}</div>
              </div>
              <button onClick={() => off([a])} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 40, fontSize: 13, whiteSpace: "nowrap" }}>Turn off</button>
            </div>
          ))}
          {list.length > 1 && <button onClick={() => off(list)} disabled={tx.running} className="btn btn-dark" style={{ minHeight: 48 }}>{tx.running ? "Confirm in your wallet…" : `Turn all ${list.length} off`}</button>}
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)", lineHeight: 1.55 }}>Turning one off stops the keeper; the permissions it used stay until you revoke them on <Link prefetch={false} href="/app/permissions">Permissions</Link>. What keepers already did is in &ldquo;Done for you&rdquo; on the Dashboard and in <Link prefetch={false} href="/app/history">History</Link>.</p>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
    </div>
  );
}
