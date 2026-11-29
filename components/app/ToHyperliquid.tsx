"use client";
import { useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits, parseUnits, parseAbi, type Address } from "viem";
import { erc20Abi } from "@/lib/aave";
import { hyperEvm } from "@/lib/chains";
import { Notice, Sheet, StepList } from "./Sheet";
import { useSteps } from "./useSteps";

/** Circle's CoreDepositWallet on HyperEVM (USDC's linked contract in Hyperliquid spotMeta). */
const USDC: Address = "0xb88339CB7199b77E23DB6E890353E22632Ba630f";
const CORE_DEPOSIT: Address = "0x6b9e773128f453f5c2c60935ee2de2cbc5390a24";
const depositAbi = parseAbi(["function deposit(uint256 amount, uint32 destinationDex)"]);
const PERPS = 0, SPOT = 4294967295;

/** Send USDC from HyperEVM straight into the same address's Hyperliquid account, ready to trade perps. */
export default function ToHyperliquid({ initial, onClose }: { initial?: number; onClose: () => void }) {
  const { address } = useAccount();
  const client = usePublicClient({ chainId: hyperEvm.id });
  const tx = useSteps(undefined, "bridge");
  const [dex, setDex] = useState<"perps" | "spot">("perps");
  const bal = useQuery({ queryKey: ["usdc", address, tx.done], enabled: !!address && !!client, queryFn: async () => Number(formatUnits(await client!.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address!] }), 6)) });
  const [amount, setAmount] = useState(initial ? String(Math.floor(initial * 100) / 100) : "");
  const qty = Number(amount) || 0;
  const blocked = qty < 1 ? "Enter at least 1 USDC" : qty > (bal.data ?? 0) + 1e-6 ? "More than your USDC on HyperEVM" : null;
  async function go() {
    if (!address) return;
    const wei = parseUnits(qty.toFixed(6), 6);
    await tx.run([{ key: "approve", label: "Approve USDC" }, { key: "dep", label: `Send ${qty.toLocaleString()} USDC to Hyperliquid ${dex}` }], async ({ client, send, skip }) => {
      const al = await client.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, CORE_DEPOSIT] });
      if (al >= wei) skip("approve"); else await send("approve", { address: USDC, abi: erc20Abi, functionName: "approve", args: [CORE_DEPOSIT, wei] });
      await send("dep", { address: CORE_DEPOSIT, abi: depositAbi, functionName: "deposit", args: [wei, dex === "perps" ? PERPS : SPOT] });
    }, () => qty, { batch: true });
  }
  return (
    <Sheet title="Send USDC to Hyperliquid" onClose={onClose} locked={tx.running}>
      {!tx.steps.length && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, background: "var(--surface-2)", padding: 4, borderRadius: 14 }} role="tablist">
            {(["perps", "spot"] as const).map((k) => <button key={k} role="tab" aria-selected={dex === k} onClick={() => setDex(k)} style={{ minHeight: 40, border: 0, borderRadius: 10, cursor: "pointer", fontWeight: 600, fontSize: 14, background: dex === k ? "var(--surface)" : "transparent", color: "var(--ink)" }}>{k === "perps" ? "Perps account" : "Spot account"}</button>)}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
            <span>HyperEVM balance {(bal.data ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} USDC</span>
            <button onClick={() => setAmount(String(Math.floor((bal.data ?? 0) * 100) / 100))} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, cursor: "pointer", minHeight: 32 }}>Max</button>
          </div>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" aria-label="USDC amount" className="num" style={{ width: "100%", minHeight: 52, fontSize: 22, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", background: "var(--surface)", color: "var(--ink)" }} />
          <Notice tone="warn">Goes through Circle&apos;s CoreDepositWallet to the same address on Hyperliquid, usually within seconds. Only USDC is supported this way. Trading with borrowed money adds liquidation risk on both sides: watch your loan health as well as your perp margin.</Notice>
        </>
      )}
      <StepList steps={tx.steps} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">Sent. It shows up in your Hyperliquid {dex} balance shortly. <a href="https://app.hyperliquid.xyz/trade" target="_blank" rel="noopener noreferrer">Open Hyperliquid</a></Notice>}
      {tx.done ? <button onClick={onClose} className="btn btn-dark" style={{ minHeight: 50 }}>Close</button> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>{tx.running ? "Confirm in your wallet…" : blocked ?? (tx.error ? "Try again" : "Send to Hyperliquid")}</button>
      )}
    </Sheet>
  );
}
