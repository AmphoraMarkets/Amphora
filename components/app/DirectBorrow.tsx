"use client";
import dynamic from "next/dynamic";
const ToHyperliquid = dynamic(() => import("./ToHyperliquid"), { ssr: false });
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAccount, useChainId, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";
import { formatUnits, parseUnits, type Hash } from "viem";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, erc20Abi, poolAbi, wethAbi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { usd } from "@/lib/format";
import WalletButton from "./WalletButton";
import { track } from "./track";
import { Icon } from "../Icon";

type StepState = "idle" | "active" | "done" | "skip" | "error";
type Step = { key: string; label: string; state: StepState; hash?: Hash };

/**
 * Executes a routed borrow from the user's own wallet: wrap (HYPE only) → approve → supply → borrow.
 * Every transaction goes straight to the lender's contracts; Amphora never takes custody.
 */
export default function DirectBorrow({ lenderId, collateral, borrow, collateralAmount, borrowAmount, onClose }: {
  lenderId: string; collateral: string; borrow: string; collateralAmount: number; borrowAmount: number; onClose: () => void;
}) {
  const [toHl, setToHl] = useState(false);
  const m = AAVE_MARKETS[lenderId];
  const col = COLLATERAL_TOKENS[collateral];
  const bor = BORROW_TOKENS[borrow];
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [ack, setAck] = useState(false);
  const done = steps.length > 0 && steps.every((s) => s.state === "done" || s.state === "skip");

  const colWei = parseUnits(collateralAmount.toFixed(Math.min(col.decimals, 8)), col.decimals);
  const borWei = parseUnits((Math.floor(borrowAmount * 100) / 100).toFixed(2), bor.decimals);

  const set = (key: string, patch: Partial<Step>) => setSteps((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function run() {
    if (!address || !client) return;
    setError(null); setRunning(true);
    const plan: Step[] = [
      ...(col.native ? [{ key: "wrap", label: "Wrap HYPE to WHYPE", state: "idle" as StepState }] : []),
      { key: "approve", label: `Approve ${col.symbol}`, state: "idle" },
      { key: "supply", label: `Supply ${collateralAmount} ${col.symbol} to ${m.name}`, state: "idle" },
      { key: "borrow", label: `Borrow ${(Math.floor(borrowAmount * 100) / 100).toLocaleString()} ${bor.symbol}`, state: "idle" }
    ];
    setSteps(plan);
    let current = plan[0].key;
    try {
      if (chainId !== hyperEvm.id) await switchChainAsync({ chainId: hyperEvm.id });
      const send = async (key: string, req: Record<string, unknown>) => {
        current = key; set(key, { state: "active" });
        const hash = await writeContractAsync({ ...req, chainId: hyperEvm.id } as unknown as Parameters<typeof writeContractAsync>[0]);
        set(key, { hash });
        const rc = await client.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("Transaction reverted");
        set(key, { state: "done" });
      };

      if (col.native) {
        const have = await client.readContract({ address: col.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        if (have >= colWei) { current = "wrap"; set("wrap", { state: "skip" }); }
        else {
          const native = await client.getBalance({ address });
          const need = colWei - have;
          if (native < need) throw new Error(`Not enough HYPE on HyperEVM. Need ${formatUnits(need, 18)} more.`);
          await send("wrap", { address: col.address, abi: wethAbi, functionName: "deposit", value: need });
        }
      } else {
        const have = await client.readContract({ address: col.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
        if (have < colWei) throw new Error(`Not enough ${col.symbol} on HyperEVM. You have ${formatUnits(have, col.decimals)}.`);
      }

      const allowance = await client.readContract({ address: col.address, abi: erc20Abi, functionName: "allowance", args: [address, m.pool] });
      if (allowance >= colWei) { current = "approve"; set("approve", { state: "skip" }); }
      else await send("approve", { address: col.address, abi: erc20Abi, functionName: "approve", args: [m.pool, colWei] });

      await send("supply", { address: m.pool, abi: poolAbi, functionName: "supply", args: [col.address, colWei, address, 0] });

      // Check the lender's own limit before asking for the borrow signature.
      const acct = await client.readContract({ address: m.pool, abi: poolAbi, functionName: "getUserAccountData", args: [address] });
      const availUsd = Number(acct[2]) / 1e8;
      if (availUsd < borrowAmount) throw new Error(`${m.name} allows ${usd(availUsd)} more borrowing on this account. Lower the LTV and borrow from the lender app, or try again.`);
      await send("borrow", { address: m.pool, abi: poolAbi, functionName: "borrow", args: [bor.address, borWei, 2n, 0, address] });
      track({ type: "tx", address, feature: "borrow", usd: borrowAmount });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/rejected|denied/i.test(msg) ? "You rejected the request in your wallet." : msg.split("\n")[0].slice(0, 220));
      set(current, { state: "error" });
    } finally {
      setRunning(false);
    }
  }

  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);
  if (!mounted) return null;

  const dot = (s: StepState) => ({ idle: "#DDE5E3", active: "#F2B544", done: "#22B39A", skip: "#B8C4C1", error: "#E0704F" })[s];

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Borrow on ${m.name}`} onClick={(e) => { if (e.target === e.currentTarget && !running) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(11,20,38,0.45)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div className="card rise" style={{ background: "var(--surface)", width: "100%", maxWidth: 480, marginBottom: "max(12px, env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 14, maxHeight: "88vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: 18, fontWeight: 600 }}>Borrow on {m.name}</div>
          <button onClick={onClose} disabled={running} aria-label="Close" style={{ width: 44, height: 44, border: 0, borderRadius: 999, background: "var(--surface-2)", cursor: "pointer", fontSize: 20 }}>×</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>You supply</div><div className="num" style={{ fontWeight: 600 }}>{collateralAmount} {collateral}</div></div>
          <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>You receive</div><div className="num" style={{ fontWeight: 600 }}>{(Math.floor(borrowAmount * 100) / 100).toLocaleString()} {bor.symbol}</div></div>
        </div>

        {steps.length > 0 && (
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {steps.map((s) => (
              <li key={s.key} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
                <span aria-hidden style={{ width: 12, height: 12, borderRadius: 6, background: dot(s.state), boxShadow: s.state === "active" ? "0 0 0 5px rgba(242,181,68,0.25)" : "none", transition: "all .3s" }} />
                <span style={{ flexGrow: 1, color: s.state === "skip" ? "var(--muted)" : "var(--ink)" }}>{s.label}{s.state === "skip" ? " (not needed)" : ""}</span>
                {s.hash && <a href={`https://hyperevmscan.io/tx/${s.hash}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "var(--aqua-deep)", display: "inline-flex", alignItems: "center", gap: 4, minHeight: 32 }}>Tx <Icon name="ext" size={12} /></a>}
              </li>
            ))}
          </ol>
        )}
        {error && <div style={{ background: "var(--err-bg)", color: "var(--err-fg)", borderRadius: 14, padding: "10px 12px", fontSize: 13, lineHeight: 1.5 }}>{error}</div>}
        {done && <div style={{ background: "var(--ok-bg)", color: "var(--ok-fg)", borderRadius: 14, padding: "10px 12px", fontSize: 14, lineHeight: 1.5 }}>Done. {bor.symbol} is in your wallet on HyperEVM, and your position lives on {m.name}. Track its health on the Dashboard.</div>}
      {done && bor.symbol === "USDC" && <button onClick={() => setToHl(true)} className="btn btn-ghost" style={{ minHeight: 46 }}>Send this USDC to Hyperliquid to trade</button>}
      {toHl && <ToHyperliquid initial={borrowAmount} onClose={() => setToHl(false)} />}

        {!isConnected ? (
          <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div>
        ) : done ? (
          <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button>
        ) : (
          <>
            {!running && steps.length === 0 && (
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, lineHeight: 1.5, color: "var(--ink-2)", cursor: "pointer" }}>
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
                <span>I understand my collateral goes to {m.name}&apos;s contracts on HyperEVM, not Amphora, and can be liquidated if its value falls.</span>
              </label>
            )}
            <button onClick={run} disabled={running || (!ack && steps.length === 0)} className="btn btn-dark" style={{ minHeight: 50, opacity: running || (!ack && steps.length === 0) ? 0.6 : 1 }}>
              {running ? "Confirm in your wallet…" : error ? "Try again" : `Start · ${col.native ? 4 : 3} steps`}
            </button>
          </>
        )}
        <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Runs on HyperEVM (chain 999). Your wallet will ask you to switch network if needed. Each step is a separate signature.</p>
      </div>
    </div>,
    document.body
  );
}