"use client";
import { useState } from "react";
import { useAccount } from "wagmi";
import { maxUint256, parseUnits, type Address, type PublicClient } from "viem";
import { AAVE_MARKETS, erc20Abi, poolAbi, wethAbi } from "@/lib/aave";
import { LEND_ASSETS, type LendAsset, type LendOffer } from "@/lib/lend";
import { vaultAbi, type VaultPosition } from "@/lib/morpho";
import { pct } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

type Source = { id: string; name: string; apy: number; amount: number; kind: "pool" | "vault"; vault?: Address };
const MIN_GAIN_PP = 0.5;

/** Shares to redeem for "everything": Morpho Vault V2 reports maxRedeem = 0 by design, so fall back to the balance. */
async function allShares(client: PublicClient, vault: Address, owner: Address) {
  const [bal, max] = await Promise.all([
    client.readContract({ address: vault, abi: vaultAbi, functionName: "balanceOf", args: [owner] }),
    client.readContract({ address: vault, abi: vaultAbi, functionName: "maxRedeem", args: [owner] }).catch(() => 0n)
  ]);
  return max > 0n && max < bal ? max : bal;
}

/** Suggests moving an idle deposit to the best open rate for the same asset, and does it in one flow. */
export function RotateBanner({ asset, offers, pools, vaults, onDone }: {
  asset: LendAsset; offers: LendOffer[];
  pools: { lender: string; lenderId: string; amount: number; free: boolean }[];
  vaults: VaultPosition[]; onDone: () => void;
}) {
  const [open, setOpen] = useState<{ from: Source; to: LendOffer } | null>(null);
  const best = offers.find((o) => o.open);
  if (!best) return null;
  // Pool deposits backing a loan stay put: moving them would change that loan's health.
  const sources: Source[] = [
    ...pools.filter((p) => p.free).map((p) => ({ id: p.lenderId, name: p.lender, apy: offers.find((o) => o.lenderId === p.lenderId)?.apy ?? 0, amount: p.amount, kind: "pool" as const })),
    ...vaults.map((v) => ({ id: `vault:${v.vault.address}`, name: v.vault.name, apy: v.vault.apy, amount: v.assets, kind: "vault" as const, vault: v.vault.address }))
  ];
  const cand = sources
    .filter((s) => s.id !== best.lenderId && best.apy - s.apy >= MIN_GAIN_PP && s.amount > 0)
    .sort((x, y) => y.amount * (best.apy - y.apy) - x.amount * (best.apy - x.apy))[0];
  if (!cand) return null;
  const gain = (cand.amount * (best.apy - cand.apy)) / 100;
  return (
    <>
      <div className="card rise" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, boxShadow: "inset 0 0 0 2px var(--aqua)" }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>Earn more on your {asset}</div>
        <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.5 }}>
          Your {cand.amount.toLocaleString(undefined, { maximumFractionDigits: 4 })} {asset} on {cand.name} earns <b className="num">{pct(cand.apy / 100, 2)}</b>. {best.name} pays <b className="num" style={{ color: "var(--aqua-deep)" }}>{pct(best.apy / 100, 2)}</b> now: about <b className="num">+{gain.toLocaleString(undefined, { maximumFractionDigits: asset.startsWith("USD") ? 0 : 4 })} {asset}</b> a year.
        </div>
        <button onClick={() => setOpen({ from: cand, to: best })} className="btn btn-dark" style={{ minHeight: 46, fontSize: 15 }}>Move to {best.name}</button>
      </div>
      {open && <RotateSheet asset={asset} from={open.from} to={open.to} onClose={() => setOpen(null)} onDone={onDone} />}
    </>
  );
}

function RotateSheet({ asset, from, to, onClose, onDone }: { asset: LendAsset; from: Source; to: LendOffer; onClose: () => void; onDone: () => void }) {
  const a = LEND_ASSETS[asset];
  const { address } = useAccount();
  const tx = useSteps(undefined, "lend");
  const target: Address = to.kind === "vault" ? to.vault! : AAVE_MARKETS[to.lenderId].pool;
  const plan = [
    { key: "out", label: `Withdraw all ${asset} from ${from.name}` },
    { key: "approve", label: `Approve ${a.native ? "WHYPE" : asset} for ${to.name}` },
    { key: "in", label: `Deposit into ${to.name}` }
  ];
  async function go() {
    if (!address) return;
    const ok = await tx.run(plan, async ({ client, send, skip }) => {
      const before = await client.readContract({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (from.kind === "vault") {
        const shares = await allShares(client as PublicClient, from.vault!, address);
        await send("out", { address: from.vault!, abi: vaultAbi, functionName: "redeem", args: [shares, address, address] });
      } else {
        await send("out", { address: AAVE_MARKETS[from.id].pool, abi: poolAbi, functionName: "withdraw", args: [a.address, maxUint256, address] });
      }
      const after = await client.readContract({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      const moved = after - before;
      if (moved <= 0n) throw new Error("Nothing came back from the withdrawal. Check liquidity and try again.");
      const al = await client.readContract({ address: a.address, abi: erc20Abi, functionName: "allowance", args: [address, target] });
      if (al >= moved) skip("approve"); else await send("approve", { address: a.address, abi: erc20Abi, functionName: "approve", args: [target, moved] });
      if (to.kind === "vault") await send("in", { address: target, abi: vaultAbi, functionName: "deposit", args: [moved, address] });
      else await send("in", { address: target, abi: poolAbi, functionName: "supply", args: [a.address, moved, address, 0] });
    });
    if (ok) onDone();
  }
  return (
    <Sheet title={`Move ${asset} to ${to.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>From · {from.name}</div><div className="num" style={{ fontWeight: 600 }}>{pct(from.apy / 100, 2)}</div></div>
          <div style={{ background: "var(--ok-bg)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--ok-fg)" }}>To · {to.name}</div><div className="num" style={{ fontWeight: 600, color: "var(--ok-fg)" }}>{pct(to.apy / 100, 2)}</div></div>
        </div>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Moved. Your {asset} now earns on {to.name}.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : tx.error ? "Try again" : "Start · 3 steps"}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Rates move with demand, so the gap can shrink later. Each step is a separate signature straight to the lender&apos;s contracts.</p>
    </Sheet>
  );
}

/** Withdraw from a Morpho vault: part by amount, or everything the vault lets out right now. */
export function VaultWithdraw({ pos, asset, onClose, onDone }: { pos: VaultPosition; asset: LendAsset; onClose: () => void; onDone: () => void }) {
  const a = LEND_ASSETS[asset];
  const { address } = useAccount();
  const tx = useSteps(undefined, "lend");
  const [amount, setAmount] = useState("");
  const qty = Number(amount) || 0;
  const all = qty >= pos.assets * 0.9999;
  const blocked = qty <= 0 ? "Enter an amount" : qty > pos.assets * 1.0001 ? "More than you hold" : null;
  const plan = [{ key: "out", label: `Withdraw ${all ? "all" : qty} ${asset} from ${pos.vault.name}` }, ...(a.native ? [{ key: "unwrap", label: "Unwrap WHYPE to HYPE" }] : [])];
  async function go() {
    if (!address) return;
    const ok = await tx.run(plan, async ({ client, send }) => {
      const before = await client.readContract({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (all) {
        const shares = await allShares(client as PublicClient, pos.vault.address, address);
        await send("out", { address: pos.vault.address, abi: vaultAbi, functionName: "redeem", args: [shares, address, address] });
      } else {
        await send("out", { address: pos.vault.address, abi: vaultAbi, functionName: "withdraw", args: [parseUnits(qty.toFixed(Math.min(8, a.decimals)), a.decimals), address, address] });
      }
      if (a.native) {
        const got = (await client.readContract({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })) - before;
        if (got > 0n) await send("unwrap", { address: a.address, abi: wethAbi, functionName: "withdraw", args: [got] });
      }
    });
    if (ok) onDone();
  }
  return (
    <Sheet title={`Withdraw from ${pos.vault.name}`} onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
            <span>You hold {pos.assets.toLocaleString(undefined, { maximumFractionDigits: 6 })} {asset}</span>
            <button onClick={() => setAmount(String(pos.assets))} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, cursor: "pointer", minHeight: 32 }}>Max</button>
          </div>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0" aria-label="Amount"
            className="num" style={{ width: "100%", minHeight: 52, fontSize: 22, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", background: "var(--surface)", color: "var(--ink)" }} />
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Withdrawn to your wallet on HyperEVM.</Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : "Withdraw")}</button>
      )}
    </Sheet>
  );
}
