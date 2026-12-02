"use client";
import { useMemo, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { erc20Abi } from "@/lib/aave";
import { YIELD_TO_HYPE, yieldToHypeAbi } from "@/lib/yieldToHypeAbi";
import type { MorphoVault } from "@/lib/morpho";
import { hyperEvm } from "@/lib/chains";
import { pct, usd } from "@/lib/format";
import { Logo } from "@/components/Logo";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const MAX = 2n ** 256n - 1n;
const ZERO = "0x0000000000000000000000000000000000000000";
const vault4626 = [
  { type: "function", name: "deposit", stateMutability: "nonpayable", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "convertToAssets", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "uint256" }] }
] as const;

/**
 * Earn → "Interest to HYPE": the deposit stays in a stablecoin lending vault; on a schedule the keeper swaps only the
 * interest it earned to HYPE and sends it to the lender's wallet (AmphoraYieldToHype enforces "only interest").
 */
export default function InterestToHype() {
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const [open, setOpen] = useState(false);
  const c = YIELD_TO_HYPE as `0x${string}`;
  const info = useQuery({
    queryKey: ["y2h", address], enabled: !!YIELD_TO_HYPE && !!client, refetchInterval: 60_000,
    queryFn: async () => {
      const [cap, total] = await Promise.all([client!.readContract({ address: c, abi: yieldToHypeAbi, functionName: "cap" }), client!.readContract({ address: c, abi: yieldToHypeAbi, functionName: "totalBaseline" })]);
      if (!address) return { cap, total, plan: null, interest: 0n };
      const p = await client!.readContract({ address: c, abi: yieldToHypeAbi, functionName: "plans", args: [address] });
      const interest = p[0] === ZERO ? 0n : await client!.readContract({ address: c, abi: yieldToHypeAbi, functionName: "harvestable", args: [address] });
      return { cap, total, plan: p[0] === ZERO ? null : { vault: p[0], baseline: p[1], minHarvest: p[2], every: Number(p[3]), last: Number(p[4]) }, interest };
    }
  });
  const markets = useQuery({ queryKey: ["morpho-markets"], queryFn: async () => (await (await fetch("/api/morpho")).json()) as { vaults?: MorphoVault[] }, staleTime: 60_000 });
  const allowed = useQuery({
    queryKey: ["y2h-vaults", markets.data?.vaults?.length], enabled: !!YIELD_TO_HYPE && !!client && !!markets.data,
    queryFn: async () => {
      const vs = (markets.data?.vaults ?? []).filter((v) => v.asset.decimals === 6 && /^(USDC|USD₮0|USDT0)$/.test(v.asset.symbol));
      const ok = await Promise.all(vs.map((v) => client!.readContract({ address: c, abi: yieldToHypeAbi, functionName: "allowedVault", args: [v.address] }).catch(() => false)));
      return vs.filter((_, i) => ok[i]).sort((a, b) => b.apy - a.apy);
    }
  });
  if (!YIELD_TO_HYPE) return null;
  const d = info.data;
  const room = d ? Math.max(0, Number(d.cap - d.total) / 1e6) : null;
  const planVault = d?.plan ? allowed.data?.find((v) => v.address.toLowerCase() === d.plan!.vault.toLowerCase()) : undefined;
  const best = allowed.data?.[0];

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ display: "inline-flex" }}><Logo name="USDC" size={26} /><span style={{ marginLeft: -8 }}><Logo name="HYPE" size={26} /></span></span>
        <span style={{ fontSize: 13, color: "var(--muted)" }}>Amphora · guarded launch</span>
      </div>
      <div className="serif" style={{ fontSize: 20, lineHeight: 1.25 }}>Interest to HYPE</div>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--ink-2)" }}>Keep your stablecoins in a lending vault. Every week, only the interest they earned is swapped to HYPE and sent to your wallet. Your deposit stays in the vault.</p>
      {d?.plan ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div style={{ background: "var(--surface-2)", borderRadius: 10, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>Deposit kept</div><div className="num" style={{ fontWeight: 650 }}>{usd(Number(d.plan.baseline) / 1e6)}</div></div>
          <div style={{ background: "var(--surface-2)", borderRadius: 10, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>Interest waiting</div><div className="num" style={{ fontWeight: 650, color: "var(--aqua-deep)" }}>{usd(Number(d.interest) / 1e6)}</div></div>
          <div style={{ gridColumn: "1 / -1", fontSize: 12.5, color: "var(--muted)" }}>{planVault?.name ?? "Vault"} · next swap after {new Date((d.plan.last + d.plan.every) * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC, once at least {usd(Number(d.plan.minHarvest) / 1e6)} has built up</div>
        </div>
      ) : best ? (
        <div style={{ fontSize: 13.5, color: "var(--ink-2)" }}>Best listed vault now: <b>{best.name}</b> at <b className="num">{pct(best.apy / 100, 2)}</b> a year.</div>
      ) : null}
      {room != null && <div style={{ fontSize: 12, color: "var(--muted)" }}>Launch cap: {usd(room, true)} of {usd(Number(d!.cap) / 1e6, true)} left. Not yet audited by a third party.</div>}
      {!isConnected ? <WalletButton /> : <button onClick={() => setOpen(true)} className="btn btn-dark" style={{ minHeight: 46, fontSize: 15 }}>{d?.plan ? "Manage" : "Start"}</button>}
      {open && <Y2HSheet vaults={allowed.data ?? []} plan={d?.plan ?? null} room={room ?? 0} onClose={() => { setOpen(false); info.refetch(); }} />}
    </div>
  );
}

function Y2HSheet({ vaults, plan, room, onClose }: { vaults: MorphoVault[]; plan: { vault: string; baseline: bigint } | null; room: number; onClose: () => void }) {
  const { address } = useAccount();
  const tx = useSteps(undefined, "earn");
  const c = YIELD_TO_HYPE as `0x${string}`;
  const [vaultAddr, setVaultAddr] = useState(plan?.vault ?? vaults[0]?.address ?? "");
  const v = useMemo(() => vaults.find((x) => x.address.toLowerCase() === vaultAddr.toLowerCase()), [vaults, vaultAddr]);
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState(7);
  const [minH, setMinH] = useState(5);
  const amt = Number(amount) || 0;

  async function start() {
    if (!address || !v) return;
    const raw = BigInt(Math.round(amt * 1e6));
    const plan = [
      ...(raw > 0n ? [{ key: "apA", label: `Allow ${v.name} to take ${amt} ${v.asset.symbol}` }, { key: "dep", label: `Deposit ${amt} ${v.asset.symbol} into ${v.name}` }] : []),
      { key: "apS", label: "Allow Amphora to take only the interest" },
      { key: "set", label: `Swap interest to HYPE every ${days} days` }
    ];
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      if (raw > 0n) {
        const al = await client.readContract({ address: v.asset.address, abi: erc20Abi, functionName: "allowance", args: [address, v.address] });
        if (al >= raw) skip("apA"); else await send("apA", { address: v.asset.address, abi: erc20Abi, functionName: "approve", args: [v.address, raw] });
        await send("dep", { address: v.address, abi: vault4626, functionName: "deposit", args: [raw, address] });
      }
      const al = await client.readContract({ address: v.address, abi: erc20Abi, functionName: "allowance", args: [address, c] });
      if (al > 10n ** 40n) skip("apS"); else await send("apS", { address: v.address, abi: erc20Abi, functionName: "approve", args: [c, MAX] });
      // Baseline 0 = "what I hold now": the contract sets it to the deposit's value, so only future interest is taken.
      await send("set", { address: c, abi: yieldToHypeAbi, functionName: "setPlan", args: [v.address, 0n, BigInt(Math.round(minH * 1e6)), BigInt(days * 86_400)] });
    }, () => amt, { batch: true });
    if (ok) await fetch("/api/yield-to-hype", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address }) }).catch(() => null);
  }
  async function stop() {
    if (!address || !plan) return;
    await tx.run([{ key: "cancel", label: "Stop swapping interest to HYPE" }, { key: "rev", label: "Remove Amphora's permission on your vault shares" }], async ({ send }) => {
      await send("cancel", { address: c, abi: yieldToHypeAbi, functionName: "cancel", args: [] });
      await send("rev", { address: plan.vault as `0x${string}`, abi: erc20Abi, functionName: "approve", args: [c, 0n] });
    }, () => 0, { batch: true });
  }

  return (
    <Sheet title="Interest to HYPE" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Vault
            <select value={vaultAddr} onChange={(e) => setVaultAddr(e.target.value)} style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14 }}>
              {vaults.map((x) => <option key={x.address} value={x.address}>{x.name} · {pct(x.apy / 100, 2)}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Add to the vault now ({v?.asset.symbol ?? "USDC"}, optional if you already have a deposit there)
            <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 16 }} />
          </label>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 14, alignItems: "center" }}>Swap every <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ padding: 8, borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" }}>{[1, 7, 14, 30].map((n) => <option key={n} value={n}>{n} {n === 1 ? "day" : "days"}</option>)}</select> once at least <input type="number" min={1} value={minH} onChange={(e) => setMinH(Math.max(1, Number(e.target.value)))} style={{ width: 70, padding: 8, borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" }} /> has built up</div>
          {amt > room && <Notice tone="warn">The launch cap has {usd(room, true)} left. Lower the amount.</Notice>}
          <Notice tone="warn">Your deposit stays in the vault and is never swapped, but it still carries that vault&apos;s lending risk. The contract only takes value above what you hold when you start, sells it for HYPE at no worse than the HyperCore oracle price minus 1.5%, and sends the HYPE to this wallet. If you add or withdraw later, press Start again so the baseline follows.</Notice>
          <button onClick={start} disabled={tx.running || !v || amt > room} className="btn btn-dark" style={{ minHeight: 50 }}>{plan ? "Update" : "Start"}</button>
          {plan && <button onClick={stop} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 46 }}>Stop and remove permission</button>}
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. Your plan is saved on-chain.</Notice>}
      {tx.done && <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button>}
      <p style={{ margin: 0, fontSize: 11, color: "var(--muted)" }}>Checked every 30 minutes by Amphora&apos;s keeper. No fee.</p>
    </Sheet>
  );
}
