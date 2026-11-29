"use client";
import { useEffect, useState } from "react";
import { useAccount, useBalance, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatEther, parseEther } from "viem";
import { KINETIQ, accountantAbi, stakingManagerAbi } from "@/lib/kinetiq";
import { erc20Abi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { pct, usd } from "@/lib/format";
import { Logo } from "../Logo";
import { Icon } from "../Icon";
import { Notice, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

/** Stake HYPE for kHYPE with Kinetiq, or queue an unstake, from the wallet. */
export default function StakeKhype() {
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [unstake, setUnstake] = useState(false);
  const [amount, setAmount] = useState("");
  const tx = useSteps(undefined, "stake");
  const stats = useQuery({ queryKey: ["kinetiq"], queryFn: async () => (await (await fetch("/api/kinetiq")).json()) as { apy: number | null; tvlUsd: number | null }, staleTime: 300_000 });
  const rate = useQuery({ queryKey: ["khype-rate"], enabled: !!client, queryFn: async () => Number(formatEther(await client!.readContract({ address: KINETIQ.stakingAccountant, abi: accountantAbi, functionName: "kHYPEToHYPE", args: [parseEther("1")] }))), staleTime: 300_000 });
  const hype = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address } });
  const kh = useQuery({ queryKey: ["khype-bal", address, tx.done], enabled: !!address && !!client, queryFn: async () => Number(formatEther(await client!.readContract({ address: KINETIQ.kHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address!] }))) });

  const qty = Number(amount) || 0;
  const have = unstake ? (kh.data ?? 0) : Number(formatEther(hype.data?.value ?? 0n));
  const r = rate.data ?? 1;
  const out = unstake ? qty * r : qty / r;
  const blocked = qty <= 0 ? "Enter an amount" : !unstake && qty < KINETIQ.minStake ? `Minimum stake is ${KINETIQ.minStake} HYPE` : qty > have - (unstake ? 0 : 0.01) ? `Not enough ${unstake ? "kHYPE" : "HYPE"} on HyperEVM` : null;

  async function go() {
    if (!address) return;
    const wei = parseEther(qty.toFixed(8));
    if (!unstake) {
      await tx.run([{ key: "stake", label: `Stake ${qty} HYPE with Kinetiq` }], async ({ send }) => {
        await send("stake", { address: KINETIQ.stakingManager, abi: stakingManagerAbi, functionName: "stake", value: wei });
      });
    } else {
      await tx.run([{ key: "approve", label: "Approve kHYPE for Kinetiq" }, { key: "queue", label: `Request unstake of ${qty} kHYPE` }], async ({ send, skip, client }) => {
        const al = await client.readContract({ address: KINETIQ.kHYPE, abi: erc20Abi, functionName: "allowance", args: [address, KINETIQ.stakingManager] });
        if (al >= wei) skip("approve"); else await send("approve", { address: KINETIQ.kHYPE, abi: erc20Abi, functionName: "approve", args: [KINETIQ.stakingManager, wei] });
        await send("queue", { address: KINETIQ.stakingManager, abi: stakingManagerAbi, functionName: "queueWithdrawal", args: [wei] });
      }, undefined, { batch: true });
    }
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Logo name="Kinetiq" size={36} />
        <div style={{ flexGrow: 1 }}>
          <div style={{ fontSize: 17, fontWeight: 600 }}>Stake HYPE → kHYPE</div>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>Kinetiq liquid staking · usable as collateral</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="num" style={{ fontSize: 20, fontWeight: 600, color: "var(--aqua-deep)" }}>{stats.data?.apy != null ? pct(stats.data.apy / 100, 2) : "—"}</div>
          <div style={{ fontSize: 11, color: "var(--muted)" }}>staking APY</div>
        </div>
      </div>
      <div role="tablist" style={{ display: "flex", gap: 4, padding: 4, background: "var(--surface-2)", borderRadius: 999 }}>
        {[[false, "Stake"], [true, "Unstake"]].map(([k, l]) => (
          <button key={String(k)} role="tab" aria-selected={unstake === k} onClick={() => { setUnstake(k as boolean); setAmount(""); tx.reset(); }} style={{ flex: 1, minHeight: 42, border: 0, borderRadius: 999, background: unstake === k ? "var(--navy)" : "transparent", color: unstake === k ? "var(--on-navy)" : "var(--ink-2)", fontWeight: 600, fontSize: 14, cursor: "pointer" }}>{l as string}</button>
        ))}
      </div>
      <div style={{ background: "var(--surface-2)", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
        <label htmlFor="kamt" style={{ position: "absolute", left: -9999 }}>Amount</label>
        <input id="kamt" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
        <button onClick={() => setAmount(Math.max(0, have - (unstake ? 0 : 0.05)).toFixed(4))} className="btn btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}>Max</button>
        <span style={{ fontWeight: 600 }}>{unstake ? "kHYPE" : "HYPE"}</span>
      </div>
      <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)", flexWrap: "wrap", gap: 6 }}>
        <span>You get ≈ {out.toLocaleString(undefined, { maximumFractionDigits: 4 })} {unstake ? "HYPE" : "kHYPE"}</span>
        <span>1 kHYPE = {r.toFixed(4)} HYPE{stats.data?.tvlUsd ? ` · TVL ${usd(stats.data.tvlUsd, true)}` : ""}</span>
      </div>
      {unstake && <Notice tone="warn">Unstaking takes {KINETIQ.withdrawalDays} days. After that, claim your HYPE on Kinetiq. For an instant exit, swap kHYPE to HYPE instead.</Notice>}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">{unstake ? `Unstake requested. Claim on Kinetiq in ${KINETIQ.withdrawalDays} days.` : "Staked. kHYPE is in your wallet; you can use it as collateral on Borrow."}</Notice>}
      {!mounted ? null : !isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (unstake ? "Request unstake" : "Stake")}</button>
      )}
      <a href="https://kinetiq.xyz" target="_blank" rel="noopener noreferrer" style={{ alignSelf: "center", fontSize: 13, color: "var(--aqua-deep)", display: "inline-flex", gap: 4, alignItems: "center", minHeight: 40 }}>Claims and details on Kinetiq <Icon name="ext" size={13} /></a>
    </div>
  );
}
