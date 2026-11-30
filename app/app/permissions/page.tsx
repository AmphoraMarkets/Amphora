"use client";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { parseAbi } from "viem";
import { PageTitle } from "@/components/app/ui";
import { Notice, StepList } from "@/components/app/Sheet";
import { useSteps } from "@/components/app/useSteps";
import WalletButton from "@/components/app/WalletButton";
import type { Grant, Revoke } from "@/lib/permissions";

const ABIS = {
  setAuthorization: parseAbi(["function setAuthorization(address authorized, bool newIsAuthorized)"]),
  approve: parseAbi(["function approve(address spender, uint256 amount) returns (bool)"]),
  approveDelegation: parseAbi(["function approveDelegation(address delegatee, uint256 amount)"]),
  setAddManager: parseAbi(["function setAddManager(uint256 troveId, address manager)"]),
  setRemoveManager: parseAbi(["function setRemoveManager(uint256 troveId, address manager)"])
} as const;
const call = (r: Revoke) => {
  const a = r.args.map((x) => (typeof x === "string" && /^\d+$/.test(x) ? BigInt(x) : x));
  return { address: r.address, abi: ABIS[r.fn], functionName: r.fn, args: a } as never;
};

/** Every permission this wallet gave Amphora's contracts (and the swap router), each revocable here. */
export default function Permissions() {
  const { address, isConnected } = useAccount();
  const tx = useSteps(undefined, "borrow");
  const q = useQuery({
    queryKey: ["permissions", address],
    enabled: !!address,
    queryFn: async () => (await (await fetch(`/api/permissions?user=${address}`)).json()) as { grants?: Grant[]; error?: string }
  });
  const grants = q.data?.grants ?? [];

  async function revoke(list: Grant[]) {
    const plan = list.flatMap((g) => g.revoke.map((_, i) => ({ key: `${g.id}:${i}`, label: `Revoke: ${g.spenderName} · ${g.what}` })));
    await tx.run(plan, async ({ send }) => { for (const g of list) for (const [i, r] of g.revoke.entries()) await send(`${g.id}:${i}`, call(r)); }, () => 0, { batch: true });
    q.refetch();
  }

  return (
    <div style={{ maxWidth: 680, display: "flex", flexDirection: "column", gap: 12 }}>
      <PageTitle eyebrow="Security" title="Permissions" sub="Everything this wallet allowed Amphora's contracts to do, read live from the chain. Take any of it back in one tap." />
      {!isConnected ? <WalletButton /> : q.isLoading ? <div className="card" style={{ fontSize: 14, color: "var(--muted)" }}>Reading permissions…</div> : q.data?.error ? <Notice tone="error">{q.data.error}</Notice> : !grants.length ? (
        <Notice tone="ok">No standing permissions. Nothing can act on your positions for you.</Notice>
      ) : (
        <>
          {grants.map((g) => (
            <div key={g.id} className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "14px 16px" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>{g.kind}</div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>{g.spenderName}</div>
                <div style={{ fontSize: 14, color: "var(--ink-2)" }}>{g.what}{g.amount ? ` · ${g.amount}` : ""}</div>
                <a href={`https://hyperevmscan.io/address/${g.spender}`} target="_blank" rel="noreferrer" className="num" style={{ fontSize: 12 }}>{g.spender.slice(0, 10)}…{g.spender.slice(-6)}</a>
              </div>
              <button onClick={() => revoke([g])} disabled={tx.running} className="btn btn-ghost" style={{ minHeight: 40, fontSize: 13, whiteSpace: "nowrap" }}>Revoke</button>
            </div>
          ))}
          {grants.length > 1 && <button onClick={() => revoke(grants)} disabled={tx.running} className="btn btn-dark" style={{ minHeight: 48 }}>{tx.running ? "Confirm in your wallet…" : `Revoke all ${grants.length}`}</button>}
          <Notice tone="warn">Revoking turns off the automation that used it (auto-protect, stops, auto-refinance and so on). Your loans and deposits stay where they are.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
    </div>
  );
}
