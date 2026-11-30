"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { isAddress } from "viem";
import { AAVE_MARKETS, erc20Abi, reserveTokensAbi, type LenderPosition } from "@/lib/aave";
import { MIGRATOR, MORPHO, migratorExtraAbi, morphoAbi, toParams, type MorphoPosition } from "@/lib/morpho";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

type Src = { kind: "morpho"; pos: MorphoPosition } | { kind: "aave"; pos: LenderPosition };
const MAX = 2n ** 256n - 1n;

/** Hand a whole loan (collateral + debt) to another wallet in one transaction; that wallet says yes first. */
export default function TransferLoan({ src, onClose, onDone }: { src: Src; onClose: () => void; onDone: () => void }) {
  const { address } = useAccount();
  const client = usePublicClient();
  const tx = useSteps(undefined, "borrow");
  const [to, setTo] = useState("");
  const [copied, setCopied] = useState(false);
  const coll = src.kind === "morpho" ? { address: src.pos.market.collateral.address, symbol: src.pos.market.collateral.symbol } : (() => { const s = [...src.pos.supplied].filter((x) => x.collateral).sort((a, b) => b.amount - a.amount)[0]; return s ? { address: s.address, symbol: s.symbol } : null; })();
  const debt = src.kind === "morpho" ? { address: src.pos.market.loan.address, symbol: src.pos.market.loan.symbol, amount: src.pos.debt } : (() => { const d = src.pos.borrowed[0]; return d ? { address: d.address, symbol: d.symbol, amount: d.amount } : null; })();
  const single = src.kind === "morpho" || (src.pos.borrowed.length === 1 && src.pos.supplied.filter((s) => s.collateral).length === 1);
  const valid = isAddress(to) && to.toLowerCase() !== address?.toLowerCase();
  const ready = useQuery({
    queryKey: ["transfer-ready", to, address],
    enabled: !!MIGRATOR && valid && !!client && !!address,
    refetchInterval: 8000,
    queryFn: async () => {
      const mg = MIGRATOR as `0x${string}`;
      const accepts = await client!.readContract({ address: mg, abi: migratorExtraAbi, functionName: "acceptsFrom", args: [to as `0x${string}`, address!] });
      let perm = false;
      if (src.kind === "morpho") perm = await client!.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [to as `0x${string}`, mg] });
      else {
        const m = AAVE_MARKETS[src.pos.id];
        const [, , vD] = await client!.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [debt!.address] });
        const al = await client!.readContract({ address: vD, abi: [{ type: "function", name: "borrowAllowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] }] as const, functionName: "borrowAllowance", args: [to as `0x${string}`, mg] });
        perm = Number(al) / 10 ** src.pos.borrowed[0].decimals >= debt!.amount * 1.001;
      }
      return { accepts, perm };
    }
  });
  const link = typeof window !== "undefined" && address && debt ? `${window.location.origin}/app/receive?from=${address}&kind=${src.kind}${src.kind === "aave" ? `&lender=${src.pos.id}` : ""}&debt=${debt.address}&amount=${Math.ceil(debt.amount * 1.02)}` : "";

  async function go() {
    if (!address || !MIGRATOR || !coll || !debt) return;
    const mg = MIGRATOR as `0x${string}`, dest = to as `0x${string}`;
    const plan = src.kind === "morpho"
      ? [{ key: "auth", label: "Allow Amphora's migrator on Morpho" }, { key: "go", label: `Hand the loan to ${dest.slice(0, 8)}…` }, { key: "revoke", label: "Remove the migrator's permission" }]
      : [{ key: "approve", label: `Let the migrator move your ${coll.symbol}` }, { key: "go", label: `Hand the loan to ${dest.slice(0, 8)}…` }];
    const ok = await tx.run(plan, async ({ client: c, send, skip }) => {
      if (src.kind === "morpho") {
        const authed = await c.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, mg] });
        if (authed) skip("auth"); else await send("auth", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, true] });
        await send("go", { address: mg, abi: migratorExtraAbi, functionName: "transferMorpho", args: [toParams(src.pos.market.params), dest] });
        await send("revoke", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, false] });
      } else {
        const m = AAVE_MARKETS[src.pos.id];
        const [aT] = await c.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [coll.address] });
        const al = await c.readContract({ address: aT, abi: erc20Abi, functionName: "allowance", args: [address, mg] });
        if (al > 10n ** 40n) skip("approve"); else await send("approve", { address: aT, abi: erc20Abi, functionName: "approve", args: [mg, MAX] });
        await send("go", { address: mg, abi: migratorExtraAbi, functionName: "transferAave", args: [m.pool, coll.address, debt.address, dest] });
      }
    }, () => debt.amount, { batch: src.kind === "morpho" });
    if (ok) onDone();
  }

  return (
    <Sheet title="Move this loan to another wallet" onClose={onClose} locked={tx.running}>
      {!single || !coll || !debt ? <Notice tone="warn">Works for a loan with one collateral and one debt asset.</Notice> : !tx.steps.length && (
        <>
          <div style={{ fontSize: 14, color: "var(--ink-2)" }}>The whole {coll.symbol} → {debt.symbol} loan{src.kind === "aave" ? ` on ${src.pos.name}` : " on Morpho"} moves to the new wallet in one transaction: same collateral, same debt, now owned there. Good for moving into a Safe or a hardware wallet.</div>
          <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="Receiving wallet 0x…" className="num" style={{ padding: "10px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)", fontSize: 14 }} />
          {valid && ready.data && (!ready.data.accepts || !ready.data.perm) && (
            <>
              <Notice tone="warn">The receiving wallet has to say yes first ({!ready.data.accepts ? "accept loans from you" : ""}{!ready.data.accepts && !ready.data.perm ? " and " : ""}{!ready.data.perm ? (src.kind === "morpho" ? "allow Amphora's migrator on Morpho" : `allow borrowing about ${Math.ceil(debt.amount * 1.02)} ${debt.symbol}`) : ""}). Open this link from that wallet (in a Safe: as a Safe App):</Notice>
              <button className="btn btn-ghost" style={{ minHeight: 42, fontSize: 13 }} onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } }}>{copied ? "Link copied" : "Copy the link for the receiving wallet"}</button>
            </>
          )}
          {valid && ready.data?.accepts && ready.data.perm && <Notice tone="ok">The receiving wallet is ready.</Notice>}
          <button onClick={go} disabled={!MIGRATOR || !valid || !ready.data?.accepts || !ready.data?.perm || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{!MIGRATOR ? "Not live yet" : !valid ? "Enter the receiving wallet" : !ready.data?.accepts || !ready.data?.perm ? "Waiting for the receiving wallet" : "Move the loan"}</button>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Done. The loan now belongs to {to.slice(0, 8)}…</Notice>}
      {tx.done && <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button>}
    </Sheet>
  );
}
