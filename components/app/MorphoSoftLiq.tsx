"use client";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import type { Address, Hex } from "viem";
import { MORPHO, morphoAbi, type MorphoPosition } from "@/lib/morpho";
import { PRE_LIQ_FACTORY, preLiqFactoryAbi, preLiquidation } from "@/lib/preLiquidation";
import { usd } from "@/lib/format";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const p100 = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;

/** Reads whether soft liquidation is on for a loan: the contract exists and the borrower has authorized it. */
export function useSoftLiq(pos: MorphoPosition) {
  const { address } = useAccount();
  const client = usePublicClient();
  const pl = preLiquidation(pos.market.id as Hex, pos.market.params.oracle as Address, pos.market.params.lltv);
  const q = useQuery({
    queryKey: ["softliq", pos.market.id, address],
    enabled: !!address && !!client && !!pl,
    queryFn: async () => {
      const [exists, on] = await Promise.all([
        client!.readContract({ address: PRE_LIQ_FACTORY, abi: preLiqFactoryAbi, functionName: "isPreLiquidation", args: [pl!.address] }),
        client!.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address!, pl!.address] })
      ]);
      return { exists, on };
    }
  });
  return { pl, state: q.data, refetch: q.refetch };
}

/**
 * Turn Morpho soft liquidation on or off for one loan. On: deploy the market's PreLiquidation contract through Morpho's
 * factory if nobody has yet, then authorize it on Morpho. Off: remove that authorization.
 */
export default function MorphoSoftLiq({ pos: p, onClose }: { pos: MorphoPosition; onClose: () => void }) {
  const tx = useSteps(undefined, "borrow");
  const { pl, state, refetch } = useSoftLiq(p);
  const lltv = Number(p.market.params.lltv) / 1e18;
  const ltv = p.collateralUsd > 0 ? p.debtUsd / p.collateralUsd : 0;
  const on = !!state?.on;
  // Price at which soft liquidation could start, for this loan's current size.
  const startPx = pl && p.collateral > 0 ? p.debtUsd / (p.collateral * pl.startLtv) : 0;

  async function toggle() {
    if (!pl || !state) return;
    const plan = on ? [{ key: "off", label: "Remove soft-liquidation permission" }] : [
      { key: "deploy", label: "Create this market's soft-liquidation contract (Morpho factory)" },
      { key: "on", label: "Allow it on your Morpho position" }
    ];
    const ok = await tx.run(plan, async ({ send, skip }) => {
      if (on) { await send("off", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [pl.address, false] }); return; }
      if (state.exists) skip("deploy");
      else await send("deploy", { address: PRE_LIQ_FACTORY, abi: preLiqFactoryAbi, functionName: "createPreLiquidation", args: [p.market.id as Hex, pl.params] });
      await send("on", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [pl.address, true] });
    }, () => p.debtUsd, { batch: true });
    if (ok) refetch();
  }

  return (
    <Sheet title="Soft liquidation" onClose={onClose} locked={tx.running}>
      {!pl ? <Notice tone="warn">Morpho has no default soft-liquidation setting for this market&apos;s {p100(lltv, 1)} LLTV.</Notice> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>
            Without it, a {p.market.collateral.symbol}/{p.market.loan.symbol} loan is liquidated at {p100(lltv)} LTV with Morpho&apos;s full penalty. With it on, liquidators may start earlier, at <b>{p100(pl.startLtv)}</b>, but only repay a small slice each time
            (up to {p100(pl.closeStart)} of the debt at first, rising to {p100(pl.closeEnd, 0)} near {p100(lltv, 0)}) for a {p100(pl.bonusStart)} bonus. Each slice brings the loan back toward safety.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            {[["Your LTV", p100(ltv)], ["Soft start", p100(pl.startLtv)], ["Hard liquidation", p100(lltv)]].map(([k, v]) => (
              <div key={k} style={{ background: "var(--surface-2)", borderRadius: 12, padding: "8px 10px" }}><div style={{ fontSize: 11, color: "var(--muted)" }}>{k}</div><div className="num" style={{ fontSize: 15, fontWeight: 600 }}>{v}</div></div>
            ))}
          </div>
          {startPx > 0 && <div style={{ fontSize: 13, color: "var(--muted)" }}>For this loan, soft liquidation could begin if {p.market.collateral.symbol} falls to about {usd(startPx)}.</div>}
          <Notice tone="warn">{process.env.NEXT_PUBLIC_KEEPER_LIVE ? "Amphora's own keeper checks these loans every 5 minutes and runs the soft liquidation when allowed; other liquidators may too." : <>It only helps if a liquidator runs Morpho pre-liquidations on HyperEVM; Amphora&apos;s own keeper for this is coming. If none runs, the normal liquidation at {p100(lltv, 0)} still applies.</>} Keep liquidation alerts on either way. Uses Morpho&apos;s audited PreLiquidation contracts with Morpho&apos;s default parameters; you can turn it off at any time.</Notice>
          <StepList steps={tx.steps} />
          {tx.error && <Notice tone="error">{tx.error}</Notice>}
          <button onClick={toggle} disabled={!state || tx.running} className={on ? "btn btn-ghost" : "btn btn-dark"} style={{ minHeight: 50 }}>
            {tx.running ? "Confirm in your wallet…" : !state ? "Checking…" : on ? "Turn soft liquidation off" : "Turn soft liquidation on"}
          </button>
        </div>
      )}
    </Sheet>
  );
}

/** Inline toggle on a loan row: shows whether soft liquidation is on. */
export function SoftLiqButton({ pos, onOpen }: { pos: MorphoPosition; onOpen: () => void }) {
  const { pl, state } = useSoftLiq(pos);
  if (!pl) return null;
  return (
    <button onClick={onOpen} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, fontSize: 13, cursor: "pointer", minHeight: 36, padding: 0, display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: state?.on ? "var(--aqua)" : "var(--line-2)" }} />Soft liquidation {state ? (state.on ? "on" : "off") : ""}
    </button>
  );
}
