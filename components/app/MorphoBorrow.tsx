"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
const ToHyperliquid = dynamic(() => import("./ToHyperliquid"), { ssr: false });
import { useAccount } from "wagmi";
import { formatUnits, parseUnits, type Address } from "viem";
import { COLLATERAL_TOKENS, erc20Abi, wethAbi } from "@/lib/aave";
import { MORPHO, morphoAbi, oracleAbi, toParams, type MorphoMarket } from "@/lib/morpho";
import { pct } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

/** Borrow on one Morpho Blue market from the wallet: wrap (HYPE) → approve → supply collateral → borrow. */
export default function MorphoBorrow({ market, collateral, collateralAmount, borrowAmount, onClose }: { market: MorphoMarket; collateral: string; collateralAmount: number; borrowAmount: number; onClose: () => void }) {
  const [toHl, setToHl] = useState(false);
  const col = COLLATERAL_TOKENS[collateral];
  const { address, isConnected } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const amt = Math.floor(borrowAmount * 100) / 100;
  const colWei = parseUnits(collateralAmount.toFixed(Math.min(col.decimals, 8)), col.decimals);
  const borWei = parseUnits(amt.toFixed(2), market.loan.decimals);
  const ltv = (amt * market.loan.priceUsd) / Math.max(1e-9, collateralAmount * market.collateral.priceUsd);
  // Morpho has a single LTV line: crossing it liquidates. Keep a buffer below it.
  const cap = market.lltv - 0.05;
  const blocked = amt < 1 ? "Set an amount" : ltv > cap ? `Lower to ${pct(cap, 0)} LTV or less` : null;
  const plan = [
    ...(col.native ? [{ key: "wrap", label: "Wrap HYPE to WHYPE" }] : []),
    { key: "approve", label: `Approve ${col.symbol}` },
    { key: "supply", label: `Supply ${collateralAmount} ${col.symbol} as collateral` },
    { key: "borrow", label: `Borrow ${amt.toLocaleString()} ${market.loan.symbol}` }
  ];

  async function go() {
    if (!address) return;
    const params = toParams(market.params);
    await tx.run(plan, async ({ client, send, skip }) => {
      const have = await client.readContract({ address: col.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (col.native) {
        if (have >= colWei) skip("wrap");
        else {
          const need = colWei - have;
          if ((await client.getBalance({ address })) < need) throw new Error(`Not enough HYPE on HyperEVM. Need ${formatUnits(need, 18)} more.`);
          await send("wrap", { address: col.address, abi: wethAbi, functionName: "deposit", value: need });
        }
      } else if (have < colWei) throw new Error(`Not enough ${col.symbol} on HyperEVM. You have ${formatUnits(have, col.decimals)}.`);
      const allowance = await client.readContract({ address: col.address, abi: erc20Abi, functionName: "allowance", args: [address, MORPHO] });
      if (allowance >= colWei) skip("approve");
      else await send("approve", { address: col.address, abi: erc20Abi, functionName: "approve", args: [MORPHO, colWei] });
      await send("supply", { address: MORPHO, abi: morphoAbi, functionName: "supplyCollateral", args: [params, colWei, address, "0x"] });
      // Re-check against Morpho's own oracle before the borrow signature.
      const [pos, price] = await Promise.all([
        client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "position", args: [market.id, address] }),
        client.readContract({ address: market.params.oracle as Address, abi: oracleAbi, functionName: "price" })
      ]);
      const maxWei = (pos[2] * price) / 10n ** 36n * BigInt(Math.floor(cap * 1e6)) / 1_000_000n;
      if (borWei > maxWei) throw new Error(`Morpho's oracle allows about ${formatUnits(maxWei, market.loan.decimals)} ${market.loan.symbol} at a safe LTV. Lower the amount and try again; your collateral is already supplied.`);
      await send("borrow", { address: MORPHO, abi: morphoAbi, functionName: "borrow", args: [params, borWei, 0n, address, address] });
    }, () => amt * market.loan.priceUsd);
  }

  return (
    <Sheet title="Borrow on Morpho" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>You supply</div><div className="num" style={{ fontWeight: 600 }}>{collateralAmount} {collateral}</div></div>
            <div style={{ background: "var(--surface-2)", borderRadius: 14, padding: "10px 12px" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>You receive</div><div className="num" style={{ fontWeight: 600 }}>{amt.toLocaleString()} {market.loan.symbol}</div></div>
          </div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>Borrow APY now</span><span>{pct(market.borrowApy / 100, 2)}</span></div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>Your LTV · liquidation at</span><span>{pct(ltv, 0)} · {pct(market.lltv, 0)}</span></div>
          <Notice tone="warn">This is an isolated {market.collateral.symbol}/{market.loan.symbol} market. If your LTV reaches {pct(market.lltv, 0)}, a liquidator can repay your debt and take collateral plus a bonus.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. {market.loan.symbol} is in your wallet on HyperEVM. Manage the loan from the Dashboard.</Notice>}
      {tx.done && market.loan.symbol === "USDC" && <button onClick={() => setToHl(true)} className="btn btn-ghost" style={{ minHeight: 46 }}>Send this USDC to Hyperliquid to trade</button>}
      {toHl && <ToHyperliquid initial={amt} onClose={() => setToHl(false)} />}
      {!isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : `Start · ${plan.length} steps`)}</button>
      )}
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>Signs straight to the Morpho Blue contract on HyperEVM. Amphora never holds your collateral.</p>
    </Sheet>
  );
}
