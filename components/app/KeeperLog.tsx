"use client";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import type { KeeperAction } from "@/lib/keeperLog";

const when = (t: number) => { const m = (Date.now() - t) / 60000; return m < 60 ? `${Math.max(1, Math.round(m))} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : new Date(t).toISOString().slice(0, 10); };

/** Everything Amphora's keepers did for this wallet, with links to each transaction. Hidden until there is something to show. */
export default function KeeperLog() {
  const { address } = useAccount();
  const q = useQuery({
    queryKey: ["keeper-log", address],
    enabled: !!address,
    refetchInterval: 120_000,
    queryFn: async () => (await (await fetch(`/api/keeper-log?user=${address}`)).json()) as { actions?: KeeperAction[] }
  });
  const list = q.data?.actions ?? [];
  if (!list.length) return null;
  return (
    <details className="card" style={{ padding: "14px 18px" }}>
      <summary style={{ cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 12, listStyle: "none" }}>
        <span className="label">Done for you by Amphora</span>
        <span style={{ fontSize: 13, color: "var(--muted)" }}>{list.length} action{list.length > 1 ? "s" : ""} · last {when(list[0].at)}</span>
      </summary>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
        {list.slice(0, 30).map((a, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 14 }}>
            <span>{a.action}</span>
            <span style={{ whiteSpace: "nowrap", color: "var(--muted)", fontSize: 13 }}>
              {when(a.at)}{a.hash && <> · <a href={`https://hyperevmscan.io/tx/${a.hash}`} target="_blank" rel="noreferrer">tx</a></>}
            </span>
          </div>
        ))}
        <div style={{ fontSize: 12, color: "var(--muted)" }}>Keepers only act within the limits you set on-chain. Turn any automation off from the loan&apos;s menu, see them all on <a href="/app/automations">Your automations</a>, or take every permission back on <a href="/app/permissions">Permissions</a>.</div>
      </div>
    </details>
  );
}
