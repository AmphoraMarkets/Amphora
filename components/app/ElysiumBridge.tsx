"use client";
import { useEffect, useState } from "react";
import { useAccount, useBalance } from "wagmi";
import { formatUnits, parseAbi, parseEther } from "viem";
import { elysium, hyperEvm } from "@/lib/chains";
import { ELYSIUM_BRIDGE } from "@/lib/elysium";
import { Icon } from "../Icon";
import { Logo } from "../Logo";
import { Notice, StepList } from "./Sheet";
import { useSteps } from "./useSteps";
import WalletButton from "./WalletButton";

const inboxAbi = parseAbi(["function depositEth() payable returns (uint256)"]);
const arbSysAbi = parseAbi(["function withdrawEth(address destination) payable returns (uint256)"]);
const GAS_RESERVE = 0.02;

/** Native HYPE bridge: HyperEVM → Elysium in minutes, Elysium → HyperEVM after the rollup challenge period. */
export default function ElysiumBridge() {
  const { address, isConnected } = useAccount();
  const [toElysium, setToElysium] = useState(true);
  const [amount, setAmount] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const from = toElysium ? hyperEvm : elysium;
  const tx = useSteps(from.id);
  const balEvm = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address, refetchInterval: 15_000 } });
  const balEly = useBalance({ address, chainId: elysium.id, query: { enabled: !!address, refetchInterval: 15_000 } });
  const fromBal = Number(formatUnits((toElysium ? balEvm.data?.value : balEly.data?.value) ?? 0n, 18));
  const toBal = Number(formatUnits((toElysium ? balEly.data?.value : balEvm.data?.value) ?? 0n, 18));
  const qty = Number(amount) || 0;
  const blocked = qty <= 0 ? "Enter an amount" : qty > fromBal - 0.001 ? `Not enough HYPE on ${from.name}` : null;

  async function go() {
    if (!address) return;
    const value = parseEther(qty.toFixed(8));
    await tx.run([{ key: "send", label: toElysium ? `Deposit ${qty} HYPE to Elysium` : `Start withdrawal of ${qty} HYPE to HyperEVM` }], async ({ send }) => {
      if (toElysium) await send("send", { address: ELYSIUM_BRIDGE.inbox, abi: inboxAbi, functionName: "depositEth", value });
      else await send("send", { address: ELYSIUM_BRIDGE.arbSys, abi: arbSysAbi, functionName: "withdrawEth", args: [address], value });
    });
  }

  const side = (label: string, chainName: string, logo: string, bal: number) => (
    <div style={{ flex: 1, background: "#F4F7F6", borderRadius: 16, padding: "10px 12px", minWidth: 0 }}>
      <div style={{ fontSize: 12, color: "var(--muted)" }}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, marginTop: 2 }}><Logo name={logo} size={20} />{chainName}</div>
      <div className="num" style={{ fontSize: 12, color: "var(--ink-2)", marginTop: 4 }}>{mounted && isConnected ? `${bal.toLocaleString(undefined, { maximumFractionDigits: 4 })} HYPE` : "—"}</div>
    </div>
  );

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontSize: 17, fontWeight: 600 }}>Bridge HYPE</div>
        <span className="pill pill-deep">Canonical bridge</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {side("From", from.name, toElysium ? "HyperEVM" : "Kinetiq", fromBal)}
        <button onClick={() => { setToElysium(!toElysium); tx.reset(); }} aria-label="Switch direction" style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 999, border: 0, background: "var(--navy)", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="swap" size={18} /></button>
        {side("To", toElysium ? "Elysium" : "HyperEVM", toElysium ? "Kinetiq" : "HyperEVM", toBal)}
      </div>
      <div style={{ background: "#F4F7F6", borderRadius: 16, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
        <label htmlFor="bamt" style={{ position: "absolute", left: -9999 }}>Amount of HYPE</label>
        <input id="bamt" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} className="num" style={{ flexGrow: 1, minWidth: 0, border: 0, background: "transparent", fontSize: 26, fontWeight: 600, minHeight: 44, outline: "none", color: "var(--ink)" }} />
        <button onClick={() => setAmount(Math.max(0, fromBal - GAS_RESERVE).toFixed(4))} className="btn btn-ghost" style={{ minHeight: 36, padding: "0 12px", fontSize: 13 }}>Max</button>
        <span style={{ fontWeight: 600 }}>HYPE</span>
      </div>
      <Notice tone={toElysium ? "ok" : "warn"}>
        {toElysium
          ? "Arrives on Elysium 1:1 as native gas, usually within a few minutes."
          : "Withdrawals go through Elysium's rollup challenge period (about a week). After that, claim the HYPE on HyperEVM from the official Elysium bridge."}
      </Notice>
      <StepList steps={tx.steps} explorer={toElysium ? "https://hyperevmscan.io/tx/" : "https://elysium.kinetiq.xyz/explorer/tx/"} />
      {tx.error && <Notice tone="error">{tx.error}</Notice>}
      {tx.done && <Notice tone="ok">{toElysium ? "Deposit sent. Your Elysium balance updates once the message lands." : "Withdrawal started. Come back after the challenge period to claim on HyperEVM."}</Notice>}
      {!mounted ? null : !isConnected ? <div style={{ display: "flex", justifyContent: "center" }}><WalletButton /></div> : (
        <button onClick={go} disabled={!!blocked || tx.running} className="btn btn-dark" style={{ minHeight: 50, opacity: blocked || tx.running ? 0.55 : 1 }}>
          {tx.running ? "Confirm in your wallet…" : blocked ?? (toElysium ? "Bridge to Elysium" : "Withdraw to HyperEVM")}
        </button>
      )}
      <a href="https://elysium.kinetiq.xyz" target="_blank" rel="noopener noreferrer" style={{ alignSelf: "center", fontSize: 13, color: "var(--aqua-deep)", display: "inline-flex", gap: 4, alignItems: "center", minHeight: 40 }}>Official Elysium bridge · claims <Icon name="ext" size={13} /></a>
    </div>
  );
}
