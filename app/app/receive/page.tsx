"use client";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { isAddress } from "viem";
import { PageTitle } from "@/components/app/ui";
import { Notice, StepList } from "@/components/app/Sheet";
import { useSteps } from "@/components/app/useSteps";
import WalletButton from "@/components/app/WalletButton";
import { AAVE_MARKETS, reserveTokensAbi } from "@/lib/aave";
import { MIGRATOR, MORPHO, delegationAbi, migratorExtraAbi, morphoAbi } from "@/lib/morpho";

/**
 * The receiving side of a loan transfer: this wallet (often a Safe) accepts loans from the sending wallet and gives
 * Amphora's migrator the one permission the move needs (Morpho authorization, or credit delegation on the lender).
 */
export default function Receive() {
  const { address, isConnected } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const [q, setQ] = useState<{ from: string; kind: string; lender: string; debt: string; amount: number } | null>(null);
  useEffect(() => { const p = new URLSearchParams(window.location.search); setQ({ from: p.get("from") ?? "", kind: p.get("kind") ?? "", lender: p.get("lender") ?? "", debt: p.get("debt") ?? "", amount: Number(p.get("amount") ?? 0) }); }, []);
  const ok = !!q && isAddress(q.from) && (q.kind === "morpho" || (q.kind === "aave" && q.lender in AAVE_MARKETS && isAddress(q.debt) && q.amount > 0));

  async function accept() {
    if (!q || !MIGRATOR || !address) return;
    const mg = MIGRATOR as `0x${string}`;
    const plan = [{ key: "accept", label: `Accept loans from ${q.from.slice(0, 8)}…` }, { key: "perm", label: q.kind === "morpho" ? "Allow Amphora's migrator on Morpho" : `Allow borrowing up to ${q.amount.toLocaleString()} for the move` }];
    await tx.run(plan, async ({ client, send, skip }) => {
      await send("accept", { address: mg, abi: migratorExtraAbi, functionName: "setAcceptFrom", args: [q.from as `0x${string}`, true] });
      if (q.kind === "morpho") {
        const authed = await client.readContract({ address: MORPHO, abi: morphoAbi, functionName: "isAuthorized", args: [address, mg] });
        if (authed) skip("perm"); else await send("perm", { address: MORPHO, abi: morphoAbi, functionName: "setAuthorization", args: [mg, true] });
      } else {
        const m = AAVE_MARKETS[q.lender];
        const [, , vD] = await client.readContract({ address: m.dataProvider, abi: reserveTokensAbi, functionName: "getReserveTokensAddresses", args: [q.debt as `0x${string}`] });
        const dec = await client.readContract({ address: q.debt as `0x${string}`, abi: [{ type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] }] as const, functionName: "decimals" });
        await send("perm", { address: vD, abi: delegationAbi, functionName: "approveDelegation", args: [mg, BigInt(Math.ceil(q.amount)) * 10n ** BigInt(dec)] });
      }
    }, () => q.amount, { batch: true });
  }

  return (
    <div style={{ maxWidth: 560, display: "flex", flexDirection: "column", gap: 12 }}>
      <PageTitle eyebrow="Loan transfer" title="Receive a loan" sub="Another wallet wants to hand its loan to this one." />
      {!isConnected ? <WalletButton /> : !ok ? <Notice tone="warn">This link is incomplete. Ask the sender to copy it again from &ldquo;Move this loan to another wallet&rdquo;.</Notice> : (
        <>
          <div className="card" style={{ fontSize: 14, lineHeight: 1.6, color: "var(--ink-2)" }}>From <b className="num">{q!.from}</b> to this wallet (<span className="num">{address}</span>): a {q!.kind === "morpho" ? "Morpho" : AAVE_MARKETS[q!.lender].name} loan with its collateral. After the move this wallet owns the collateral and owes the debt, so only accept from a wallet you control or trust.</div>
          <Notice tone="warn">{q!.kind === "morpho" ? "Morpho authorization lets Amphora's migrator manage this wallet's Morpho positions; it only uses it to receive this loan. Remove it on Morpho afterwards if you like." : "Credit delegation lets the migrator open this much debt in this wallet's name, only to receive the loan."}</Notice>
          <StepList steps={tx.steps} />
          {tx.error && <Notice tone="error">{tx.error}</Notice>}
          {tx.done ? <Notice tone="ok">Ready. Tell the sender to press &ldquo;Move the loan&rdquo;.</Notice> : <button onClick={accept} disabled={!MIGRATOR || tx.running} className="btn btn-dark" style={{ minHeight: 50 }}>{!MIGRATOR ? "Not live yet" : tx.running ? "Confirm in your wallet…" : "Accept this loan"}</button>}
        </>
      )}
    </div>
  );
}
