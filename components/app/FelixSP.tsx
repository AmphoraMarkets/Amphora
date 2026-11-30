"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { parseUnits } from "viem";
import { erc20Abi } from "@/lib/aave";
import { FELIX, type FelixBranch } from "@/lib/felix";
import { SP, spAbi, type SpPool, type SpPosition } from "@/lib/felixSp";
import { pct, usd } from "@/lib/format";
import { Logo } from "../Logo";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const COLL: Record<FelixBranch, string> = { HYPE: "HYPE", BTC: "BTC", kHYPE: "kHYPE" };

function SpSheet({ pool, pos, onClose, onDone }: { pool: SpPool; pos?: SpPosition; onClose: () => void; onDone: () => void }) {
  const { address, isConnected } = useAccount();
  const client = usePublicClient();
  const tx = useSteps(undefined, "lend");
  const [mode, setMode] = useState<"deposit" | "withdraw">(pos?.deposit ? "withdraw" : "deposit");
  const [amount, setAmount] = useState("");
  const bal = useQuery({ queryKey: ["feusd-bal", address], enabled: !!address && !!client, queryFn: async () => Number(await client!.readContract({ address: FELIX.feUSD, abi: erc20Abi, functionName: "balanceOf", args: [address!] })) / 1e18 });
  const qty = Number(amount) || 0;
  const max = mode === "deposit" ? bal.data ?? 0 : pos?.deposit ?? 0;
  const go = async () => {
    const wei = parseUnits(qty.toFixed(6), 18);
    const sp = SP[pool.branch];
    const ok = mode === "deposit"
      ? await tx.run([{ key: "approve", label: "Approve feUSD" }, { key: "go", label: `Deposit ${qty} feUSD to the ${pool.branch} Stability Pool` }], async ({ send, skip, client: c }) => {
          const al = await c.readContract({ address: FELIX.feUSD, abi: erc20Abi, functionName: "allowance", args: [address!, sp] });
          if (al >= wei) skip("approve"); else await send("approve", { address: FELIX.feUSD, abi: erc20Abi, functionName: "approve", args: [sp, wei] });
          await send("go", { address: sp, abi: spAbi, functionName: "provideToSP", args: [wei, true] });
        }, () => qty, { batch: true })
      : await tx.run([{ key: "go", label: `Withdraw ${qty} feUSD and claim gains` }], async ({ send }) => {
          await send("go", { address: sp, abi: spAbi, functionName: "withdrawFromSP", args: [qty >= (pos?.deposit ?? 0) * 0.9999 ? parseUnits(((pos?.deposit ?? 0) * 1.001).toFixed(6), 18) : wei, true] });
        }, () => qty);
    if (ok) onDone();
  };
  const claim = async () => {
    const ok = await tx.run([{ key: "go", label: "Claim gains" }], async ({ send }) => { await send("go", { address: SP[pool.branch], abi: spAbi, functionName: "withdrawFromSP", args: [0n, true] }); }, () => pos?.collGainUsd ?? 0);
    if (ok) onDone();
  };
  return (
    <Sheet title={`Felix ${pool.branch} Stability Pool`} onClose={onClose} locked={tx.running}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>Your feUSD backs Felix&apos;s {pool.branch} branch. You earn {pct(pool.apy, 2)} from borrow interest, paid in feUSD, and when a {pool.branch} trove is liquidated, part of your feUSD repays its debt and you receive its {COLL[pool.branch]}, usually worth more. In a sharp fall that {COLL[pool.branch]} can be worth less by the time you sell it.</p>
        {pos && <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>{[["Deposit", `${pos.deposit.toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD`], ["Interest earned", `${pos.yieldGain.toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD`], ["Collateral gained", `${pos.collGain.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${COLL[pool.branch]}`]].map(([k, v]) => <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 13, fontWeight: 600 }}>{v}</div></div>)}</div>}
        {pos && pos.deposit > 0 && <div role="tablist" style={{ display: "flex", gap: 6 }}>{(["deposit", "withdraw"] as const).map((m) => <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={mode === m ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 38, fontSize: 13 }}>{m === "deposit" ? "Add" : "Withdraw"}</button>)}</div>}
        <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
          <input inputMode="decimal" placeholder="0" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
          <button onClick={() => setAmount(max.toFixed(4))} className="btn btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}>Max</button><b>feUSD</b>
        </div>
        <div className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{mode === "deposit" ? `Wallet ${(bal.data ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD` : `In pool ${(pos?.deposit ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD`}</div>
        <StepList steps={tx.steps} />
        {tx.error && <Notice tone="error">{tx.error}</Notice>}
        {!isConnected ? <WalletButton /> : <button className="btn btn-dark" style={{ minHeight: 50 }} disabled={tx.running || qty <= 0 || qty > max * 1.0001} onClick={go}>{tx.running ? "Confirm in your wallet…" : mode === "deposit" ? "Deposit" : "Withdraw"}</button>}
        {pos && (pos.collGain > 0 || pos.yieldGain > 0.01) && <button className="btn btn-ghost" disabled={tx.running} onClick={claim}>Claim gains only</button>}
      </div>
    </Sheet>
  );
}

/** Felix Stability Pools in Earn: APY, size, coverage of each branch's debt, and the wallet's deposits and gains. */
export default function FelixSP() {
  const { address } = useAccount();
  const q = useQuery({ queryKey: ["felix-sp", address], staleTime: 120_000, queryFn: async () => (await (await fetch(`/api/felix/sp${address ? `?user=${address}` : ""}`)).json()) as { pools: SpPool[]; positions: SpPosition[] } });
  const [open, setOpen] = useState<SpPool | null>(null);
  if (!q.data) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="label">Felix Stability Pools · earn on feUSD</div>
      {q.data.pools.sort((a, b) => b.apy - a.apy).map((p) => {
        const mine = q.data.positions.find((x) => x.branch === p.branch);
        return (
          <div key={p.branch} className="card" style={{ padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
            <Logo name="Felix" size={34} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{p.branch} pool</div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>{usd(p.depositsUsd, true)} deposited · covers {pct(p.coverage, 0)} of {usd(p.debtUsd, true)} {p.branch} debt{p.collHeld > 0.0001 ? ` · holds ${usd(p.collUsd, true)} of ${COLL[p.branch]} gains` : ""}{mine ? ` · you: ${mine.deposit.toLocaleString(undefined, { maximumFractionDigits: 2 })} feUSD` : ""}</div>
            </div>
            <div className="num" style={{ fontSize: 18, fontWeight: 600, color: "var(--aqua-deep)" }}>{pct(p.apy, 2)}</div>
            <button className={mine ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 44, padding: "0 16px", fontSize: 14 }} onClick={() => setOpen(p)}>{mine ? "Manage" : "Deposit"}</button>
          </div>
        );
      })}
      <div style={{ fontSize: 12, color: "var(--muted)" }}>APY is the interest share (75% of each branch&apos;s borrow interest) only; liquidation gains come on top and vary.</div>
      {open && <SpSheet pool={open} pos={q.data.positions.find((x) => x.branch === open.branch)} onClose={() => setOpen(null)} onDone={() => q.refetch()} />}
    </div>
  );
}
