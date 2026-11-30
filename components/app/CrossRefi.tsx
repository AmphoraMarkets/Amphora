"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { AAVE_MARKETS, erc20Abi, reserveTokensAbi } from "@/lib/aave";
import { AUTO_REFI, MORPHO, autoRefiAbi, delegationAbi, morphoAbi } from "@/lib/morpho";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

const MAX = 2n ** 256n - 1n;

/**
 * Cross-lender auto-refinance for one loan pair (collateral + debt token): Amphora's keeper moves it to whichever of
 * HyperLend, HypurrFi or a Morpho market is cheapest by at least the borrower's margin, with no swap. The contract
 * checks the saving after the move and keeps a safety margin; the borrower grants the permissions a move needs.
 */
export default function CrossRefi({ coll, debt, debtAmount, debtDecimals, label, onClose }: { coll: { address: `0x${string}`; symbol: string }; debt: { address: `0x${string}`; symbol: string }; debtAmount: number; debtDecimals: number; label: string; onClose: () => void }) {
  const { address } = useAccount();
  const client = usePublicClient();
  const tx = useSteps(undefined, "borrow");
  const [margin, setMargin] = useState(0.5);
  const st = useQuery({
    queryKey: ["cross-refi", address],
    enabled: !!AUTO_REFI && !!address && !!client,
    queryFn: async () => (await client!.readContract({ address: AUTO_REFI as `0x${string}`, abi: autoRefiAbi, functionName: "cfg", args: [address!] }))
  });
  const on = !!st.data?.[3];

  async function save() {
    if (!address || !AUTO_REFI) return;
    const ar = AUTO_REFI as `0x${string}`;
    const pools = Object.values(AAVE_MARKETS);
    const plan = [
      { key: "cfg", label: `Turn on auto-refinance (move when ≥ ${margin} points cheaper)` },
      { key: "morpho", label: "Allow moves into and out of Morpho" },
      ...pools.flatMap((m, i) => [{ key: `a${i}`, label: `Allow moving your ${coll.symbol} on ${m.name}` }, { key: `d${i}`, label: `Allow borrowing ${debt.symbol} for you on ${m.name}` }])
    ];
    const ok = await tx.run(plan, async ({ client: c, send, skip }) => {
      await send("cfg", { address: ar, abi: autoRefiAbi, functionName: "configure", args: [Math.round(margin * 100), 86_400n, true] });
      const authed = await c.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, ar] });
      if (authed) skip("morpho"); else await send("morpho", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [ar, true] });
      // Delegation covers today's debt plus 10% of interest headroom; re-run this to raise it.
      const cap = BigInt(Math.ceil(debtAmount * 1.1 * 10 ** debtDecimals));
      for (const [i, m] of pools.entries()) {
        const [aC] = await c.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [coll.address] });
        const [, , vD] = await c.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [debt.address] });
        if (aC === "0x0000000000000000000000000000000000000000") skip(`a${i}`);
        else { const al = await c.readContract({ address: aC, abi: erc20Abi, functionName: "allowance", args: [address, ar] }); if (al > 10n ** 40n) skip(`a${i}`); else await send(`a${i}`, { address: aC, abi: erc20Abi, functionName: "approve", args: [ar, MAX] }); }
        if (vD === "0x0000000000000000000000000000000000000000") skip(`d${i}`);
        else await send(`d${i}`, { address: vD, abi: delegationAbi, functionName: "approveDelegation", args: [ar, cap] });
      }
    }, () => debtAmount, { batch: true });
    if (ok) { await fetch("/api/auto-refi", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: address, coll: coll.address, debt: debt.address }) }).catch(() => null); st.refetch(); }
  }
  async function off() {
    if (!address || !AUTO_REFI) return;
    const ar = AUTO_REFI as `0x${string}`;
    const ok = await tx.run([{ key: "off", label: "Turn auto-refinance off" }, { key: "morpho", label: "Remove the Morpho permission" }], async ({ send }) => {
      await send("off", { address: ar, abi: autoRefiAbi, functionName: "configure", args: [Math.max(10, Number(st.data?.[0] ?? 50)), 86_400n, false] });
      await send("morpho", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [ar, false] });
    }, () => debtAmount, { batch: true });
    if (ok) st.refetch();
  }

  return (
    <Sheet title="Auto-refinance across lenders" onClose={onClose} locked={tx.running}>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>Your {coll.symbol} → {debt.symbol} loan ({label}) moves by itself to HyperLend, HypurrFi or a Morpho market when one is cheaper by your margin. Same collateral, same debt token, no swap, one transaction, at most once a day. The contract checks the rate after the move and refuses one that would leave the loan close to liquidation.</p>
      <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", flexDirection: "column", gap: 4 }}>Move only when the new rate is lower by at least
        <span style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="range" min={0.25} max={3} step={0.25} value={margin} onChange={(e) => setMargin(Number(e.target.value))} style={{ flex: 1 }} /><b className="num" style={{ color: "var(--ink)", minWidth: 70, textAlign: "right" }}>{margin} pts</b></span></label>
      <Notice tone="warn">It needs: Morpho authorization, permission to move your {coll.symbol} on HyperLend and HypurrFi, and permission to borrow up to about {Math.ceil(debtAmount * 1.1).toLocaleString()} {debt.symbol} for you there. These only work through the contract&apos;s rules; turning it off removes the Morpho one, and the others can be revoked any time. No fee.</Notice>
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">{on ? "Auto-refinance is on." : "Auto-refinance is off."}</Notice>}
      <button onClick={save} disabled={!AUTO_REFI || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{!AUTO_REFI ? "Not live yet" : tx.running ? "Confirm in your wallet…" : on ? "Update" : "Turn on"}</button>
      {on && <button onClick={off} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 46 }}>Turn off</button>}
    </Sheet>
  );
}
