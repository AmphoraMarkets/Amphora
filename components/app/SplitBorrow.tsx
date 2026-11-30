"use client";
import { useAccount } from "wagmi";
import { formatUnits, parseUnits, type Address } from "viem";
import { AAVE_MARKETS, BORROW_TOKENS, COLLATERAL_TOKENS, erc20Abi, poolAbi, wethAbi } from "@/lib/aave";
import { MORPHO, morphoAbi, toParams } from "@/lib/morpho";
import type { SplitPlan } from "@/lib/splitBorrow";
import { pct } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

/**
 * Runs a split borrow from the user's wallet: wrap HYPE once if needed, then per lender approve → supply that leg's
 * share of the collateral → borrow that leg's share of the debt. Every leg runs at the same LTV.
 */
export default function SplitBorrow({ plan: raw, collateralAmount, borrowAmount, onClose }: { plan: SplitPlan; collateralAmount: number; borrowAmount: number; onClose: () => void }) {
  // The plan was sized on a rounded amount: keep its shares, apply them to the exact borrow.
  const plan = { ...raw, amount: borrowAmount, legs: raw.legs.map((l) => ({ ...l, amount: l.share * borrowAmount })) };
  const { address, isConnected } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const col = COLLATERAL_TOKENS[plan.collateral], bor = BORROW_TOKENS[plan.borrow];
  const colWei = parseUnits(collateralAmount.toFixed(Math.min(col.decimals, 8)), col.decimals);
  const legs = plan.legs.map((l, i) => {
    const last = i === plan.legs.length - 1;
    const c = last ? colWei - plan.legs.slice(0, -1).reduce((a, x) => a + (colWei * BigInt(Math.round(x.share * 1e6))) / 1_000_000n, 0n) : (colWei * BigInt(Math.round(l.share * 1e6))) / 1_000_000n;
    return { ...l, colWei: c, borWei: parseUnits((Math.floor(l.amount * 100) / 100).toFixed(2), bor.decimals) };
  });
  const steps = [
    ...(col.native ? [{ key: "wrap", label: "Wrap HYPE to WHYPE" }] : []),
    ...legs.flatMap((l, i) => [
      { key: `a${i}`, label: `Approve ${col.symbol} for ${l.name}` },
      { key: `s${i}`, label: `Supply ${formatUnits(l.colWei, col.decimals).slice(0, 10)} ${col.symbol} to ${l.name}` },
      { key: `b${i}`, label: `Borrow ${Math.floor(l.amount).toLocaleString()} ${bor.symbol} on ${l.name}` }
    ])
  ];

  async function go() {
    if (!address) return;
    await tx.run(steps, async ({ client, send, skip }) => {
      const have = await client.readContract({ address: col.address, abi: erc20Abi, functionName: "balanceOf", args: [address] });
      if (col.native) {
        if (have >= colWei) skip("wrap");
        else {
          const need = colWei - have;
          if ((await client.getBalance({ address })) < need) throw new Error(`Not enough HYPE on HyperEVM. Need ${formatUnits(need, 18)} more.`);
          await send("wrap", { address: col.address, abi: wethAbi, functionName: "deposit", value: need });
        }
      } else if (have < colWei) throw new Error(`Not enough ${col.symbol} on HyperEVM. You have ${formatUnits(have, col.decimals)}.`);
      for (const [i, l] of legs.entries()) {
        const spender = (l.kind === "aave" ? AAVE_MARKETS[l.id].pool : MORPHO) as Address;
        const al = await client.readContract({ address: col.address, abi: erc20Abi, functionName: "allowance", args: [address, spender] });
        if (al >= l.colWei) skip(`a${i}`); else await send(`a${i}`, { address: col.address, abi: erc20Abi, functionName: "approve", args: [spender, l.colWei] });
        if (l.kind === "aave") {
          await send(`s${i}`, { address: spender, abi: poolAbi, functionName: "supply", args: [col.address, l.colWei, address, 0] });
          await send(`b${i}`, { address: spender, abi: poolAbi, functionName: "borrow", args: [bor.address, l.borWei, 2n, 0, address] });
        } else {
          const p = toParams(l.params!);
          await send(`s${i}`, { address: MORPHO, abi: morphoAbi, functionName: "supplyCollateral", args: [p, l.colWei, address, "0x"] });
          await send(`b${i}`, { address: MORPHO, abi: morphoAbi, functionName: "borrow", args: [p, l.borWei, 0n, address, address] });
        }
      }
    }, () => plan.amount);
  }

  return (
    <Sheet title="Split borrow" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {plan.legs.map((l) => (
              <div key={l.id} className="num" style={{ display: "flex", justifyContent: "space-between", background: "var(--surface-2)", borderRadius: 12, padding: "9px 12px", fontSize: 14 }}>
                <span style={{ fontFamily: "var(--font-sans)", fontWeight: 600 }}>{l.name}</span>
                <span>{Math.round(l.share * 100)}% · {Math.floor(l.amount).toLocaleString()} {bor.symbol} · {pct(l.apyAfter / 100, 2)}</span>
              </div>
            ))}
          </div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>Blended APY after borrowing</span><span>{pct(plan.blendedApy / 100, 2)}{plan.bestSingle ? ` vs ${pct(plan.bestSingle.apy / 100, 2)} on ${plan.bestSingle.name} alone` : ""}</span></div>
          <div className="num" style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--ink-2)" }}><span>LTV on every leg</span><span>{pct(plan.ltv, 0)}</span></div>
          <Notice tone="warn">This opens one loan per lender, each with its own health and liquidation line. Rates are estimates from each lender&apos;s rate curve and move with the market.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. {Math.floor(plan.amount).toLocaleString()} {bor.symbol} is in your wallet; each loan shows on the Dashboard.</Notice>}
      {!isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{tx.running ? "Confirm in your wallet…" : tx.error ? "Try again" : `Start · ${steps.length} steps`}</button>
      )}
    </Sheet>
  );
}
