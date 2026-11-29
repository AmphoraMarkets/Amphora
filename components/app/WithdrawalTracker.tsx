"use client";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatEther, type Hex } from "viem";
import type { Withdrawal } from "@/lib/elysiumWithdrawals";
import { hyperEvm } from "@/lib/chains";
import { Notice, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import { Icon } from "../Icon";

const OUTBOX = "0xeC6B106DfA14428FE5Eec2a4065a7be599f02728" as const;
const outboxAbi = [{ type: "function", name: "executeTransaction", stateMutability: "nonpayable", inputs: [
  { name: "proof", type: "bytes32[]" }, { name: "index", type: "uint256" }, { name: "l2Sender", type: "address" }, { name: "to", type: "address" },
  { name: "l2Block", type: "uint256" }, { name: "l1Block", type: "uint256" }, { name: "l2Timestamp", type: "uint256" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }
], outputs: [] }] as const;

function eta(sec: number) {
  if (sec <= 0) return "any moment now";
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `~${d}d ${h}h` : h ? `~${h}h ${m}m` : `~${m}m`;
}

/** Elysium → HyperEVM withdrawals: countdown while the rollup confirms, then a one-click claim. */
export default function WithdrawalTracker({ refreshKey }: { refreshKey?: number }) {
  const { address, isConnected } = useAccount();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const q = useQuery({
    queryKey: ["ely-withdrawals", address, refreshKey],
    enabled: !!address,
    refetchInterval: 60_000,
    queryFn: async () => (await (await fetch(`/api/elysium/withdrawals?user=${address}`)).json()) as { items: Withdrawal[]; confirmedAt: number }
  });
  const tx = useSteps(hyperEvm.id, "claim");
  const [claiming, setClaiming] = useState<string | null>(null);

  async function claim(w: Withdrawal) {
    setClaiming(w.position);
    await tx.run([{ key: "claim", label: `Claim ${Number(formatEther(BigInt(w.value))).toLocaleString(undefined, { maximumFractionDigits: 4 })} HYPE on HyperEVM` }], async ({ send }) => {
      const r = await fetch(`/api/elysium/proof?position=${w.position}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Proof unavailable");
      await send("claim", { address: OUTBOX, abi: outboxAbi, functionName: "executeTransaction", args: [j.proof as Hex[], BigInt(w.position), w.caller, w.destination, BigInt(w.arbBlockNum), BigInt(w.ethBlockNum), BigInt(w.timestamp), BigInt(w.value), w.data] });
    });
    q.refetch();
  }

  if (!mounted || !isConnected) return null;
  const items = q.data?.items ?? [];
  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>Withdrawals to HyperEVM</div>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>last ~10 days</span>
      </div>
      {q.isLoading && <div className="shim" style={{ height: 48, borderRadius: 12 }} />}
      {!q.isLoading && items.length === 0 && <div style={{ fontSize: 14, color: "var(--ink-2)" }}>No withdrawals in flight.</div>}
      {items.map((w) => {
        const amt = Number(formatEther(BigInt(w.value)));
        return (
          <div key={w.position} style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
            <div style={{ flexGrow: 1, minWidth: 0 }}>
              <div className="num" style={{ fontSize: 15, fontWeight: 600 }}>{amt.toLocaleString(undefined, { maximumFractionDigits: 4 })} HYPE</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                {new Date(w.timestamp * 1000).toLocaleString()} · <a href={`https://elysium.kinetiq.xyz/explorer/tx/${w.txHash}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--aqua-deep)" }}>tx <Icon name="ext" size={11} /></a>
              </div>
            </div>
            {w.status === "claimed" && <span className="pill pill-mod">Claimed</span>}
            {w.status === "pending" && <span className="pill" style={{ background: "var(--warn-bg)", color: "var(--warn-fg)" }}>Ready in {eta(w.etaSec ?? 0)}</span>}
            {w.status === "ready" && <button onClick={() => claim(w)} disabled={tx.running} className="btn btn-dark" style={{ minHeight: 44, padding: "0 16px", fontSize: 14 }}>{tx.running && claiming === w.position ? "Confirm…" : "Claim"}</button>}
          </div>
        );
      })}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Claimed. HYPE is back in your wallet on HyperEVM.</Notice>}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Ready time is an estimate from how far behind the latest confirmed Elysium state is right now. Anyone can claim a confirmed withdrawal; the HYPE always goes to the original destination.</p>
    </div>
  );
}
