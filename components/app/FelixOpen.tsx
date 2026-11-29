"use client";
import { useEffect, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import { FELIX, FELIX_MIN_DEBT, FELIX_MIN_RATE, borrowerOpsAbi, hintHelpersAbi, troveId, troveManagerAbi } from "@/lib/felix";
import { WHYPE, erc20Abi, wethAbi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { pct } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

/** Opens a Felix trove (HYPE collateral → feUSD) straight from the wallet. */
export default function FelixOpen({ collateralAmount, borrowAmount, suggestedRate, onClose }: { collateralAmount: number; borrowAmount: number; suggestedRate: number; onClose: () => void }) {
  const b = FELIX.branches.HYPE;
  const { address, isConnected } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps();
  const [rate, setRate] = useState(Math.max(FELIX_MIN_RATE * 100, Math.ceil(suggestedRate * 10) / 10));
  const [fee, setFee] = useState<number | null>(null);
  const debt = Math.floor(borrowAmount * 100) / 100;
  const debtWei = parseUnits(debt.toFixed(2), 18);
  const rateWei = parseUnits((rate / 100).toFixed(6), 18);
  const collWei = parseUnits(collateralAmount.toFixed(8), 18);

  useEffect(() => {
    if (!client || debt < FELIX_MIN_DEBT) return;
    const t = setTimeout(() => {
      client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictOpenTroveUpfrontFee", args: [b.collIndex, debtWei, rateWei] })
        .then((f) => setFee(Number(formatUnits(f, 18)))).catch(() => setFee(null));
    }, 250);
    return () => clearTimeout(t);
  }, [client, debt, rate]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = debt < FELIX_MIN_DEBT ? `Felix loans start at ${FELIX_MIN_DEBT.toLocaleString()} feUSD` : rate < FELIX_MIN_RATE * 100 ? "Rate is below Felix's minimum" : null;

  async function go() {
    if (!address) return;
    await tx.run([
      { key: "wrap", label: "Wrap HYPE to WHYPE" },
      { key: "approve", label: "Approve WHYPE for Felix" },
      { key: "open", label: `Open trove · borrow ${debt.toLocaleString()} feUSD at ${rate.toFixed(1)}%` }
    ], async ({ send, skip, client }) => {
      const have = await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (have >= collWei) skip("wrap");
      else {
        const native = await client.getBalance({ address });
        if (native < collWei - have) throw new Error(`Not enough HYPE on HyperEVM. Need ${formatUnits(collWei - have, 18)} more.`);
        await send("wrap", { address: WHYPE, abi: wethAbi, functionName: "deposit", value: collWei - have });
      }
      const al = await client.readContract({ address: WHYPE, abi: erc20Abi, functionName: "allowance", args: [address, b.bo] });
      if (al >= collWei) skip("approve"); else await send("approve", { address: WHYPE, abi: erc20Abi, functionName: "approve", args: [b.bo, collWei] });
      // First unused owner index: trove ids are keccak(owner, index).
      let idx = 0n;
      while (idx < 50n && (await client.readContract({ address: b.tm, abi: troveManagerAbi, functionName: "getTroveStatus", args: [troveId(address, idx)] })) !== 0) idx++;
      const predicted = await client.readContract({ address: FELIX.hintHelpers, abi: hintHelpersAbi, functionName: "predictOpenTroveUpfrontFee", args: [b.collIndex, debtWei, rateWei] });
      const maxFee = (predicted * 110n) / 100n + 1n;
      // Felix requires the add/remove managers to be set; the owner manages their own trove.
      await send("open", { address: b.bo, abi: borrowerOpsAbi, functionName: "openTrove", args: [address, idx, collWei, debtWei, 0n, 0n, rateWei, maxFee, address, address, address] });
    });
  }

  return (
    <Sheet title="Borrow feUSD on Felix" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div style={{ background: "#F4F7F6", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>You lock</div><div className="num" style={{ fontWeight: 600 }}>{collateralAmount} HYPE</div></div>
            <div style={{ background: "#F4F7F6", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>You receive</div><div className="num" style={{ fontWeight: 600 }}>{debt.toLocaleString()} feUSD</div></div>
          </div>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <label htmlFor="frate" className="label">Your interest rate</label>
              <span className="num" style={{ fontSize: 20, fontWeight: 600 }}>{rate.toFixed(1)}%</span>
            </div>
            <input id="frate" type="range" min={FELIX_MIN_RATE * 100} max={15} step={0.1} value={rate} onChange={(e) => setRate(Number(e.target.value))} style={{ width: "100%", minHeight: 44 }} />
            <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Felix lets you pick your own rate. Lower rates are redeemed against first, which can close part of your loan at face value. Market average now: {pct(suggestedRate / 100, 1)}.</div>
          </div>
          {fee != null && <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>One-time upfront fee</span><span>{fee.toFixed(2)} feUSD (added to debt)</span></div>}
          <Notice tone="warn">Liquidation happens if collateral value falls below 135% of your debt.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Trove opened. feUSD is in your wallet on HyperEVM. Track it on the Dashboard.</Notice>}
      {!isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : "Start · 3 steps")}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Your trove is an NFT owned by your wallet on Felix&apos;s contracts. Amphora never holds it.</p>
    </Sheet>
  );
}
