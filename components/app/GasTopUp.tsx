"use client";
import { useState } from "react";
import { useAccount, useBalance, useWalletClient } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "viem";
import { ExchangeClient, HttpTransport } from "@nktkas/hyperliquid";
import { hyperEvm } from "@/lib/chains";
import { Notice, Sheet } from "./Sheet";

const LOW = 0.05; // HYPE: a handful of HyperEVM transactions
const HYPE_TOKEN = "HYPE:0x0d01dc56dcaaca66ad901c959b4011ec";
const HYPE_SYSTEM = "0x2222222222222222222222222222222222222222";

/** HyperEVM gas balance, with a one-signature top-up from the same address's Hyperliquid spot HYPE. */
export default function GasTopUp() {
  const { address } = useAccount();
  const { data: wallet } = useWalletClient({ chainId: hyperEvm.id });
  const evmBal = useBalance({ address, chainId: hyperEvm.id, query: { enabled: !!address, refetchInterval: 30_000 } });
  const core = useQuery({
    queryKey: ["core-hype", address], enabled: !!address, refetchInterval: 30_000,
    queryFn: async () => {
      const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "spotClearinghouseState", user: address }) }).then((x) => x.json());
      const b = (r.balances ?? []).find((x: { coin: string }) => x.coin === "HYPE");
      return b ? Number(b.total) - Number(b.hold) : 0;
    }
  });
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("0.2");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const hype = Number(formatUnits(evmBal.data?.value ?? 0n, 18));
  const low = evmBal.isSuccess && hype < LOW;
  const qty = Number(amount) || 0;

  async function send() {
    if (!wallet) return;
    setBusy(true); setMsg(null);
    try {
      const client = new ExchangeClient({ transport: new HttpTransport(), wallet });
      await client.spotSend({ destination: HYPE_SYSTEM, token: HYPE_TOKEN, amount: String(qty) });
      setMsg({ tone: "ok", text: `Sent. ${qty} HYPE arrives on HyperEVM within a few seconds.` });
      setTimeout(() => { evmBal.refetch(); core.refetch(); }, 4000);
    } catch (e) {
      const m = String((e as Error).message ?? e);
      setMsg({ tone: "error", text: /rejected|denied/i.test(m) ? "You rejected the request in your wallet." : m.split("\n")[0].slice(0, 200) });
    } finally { setBusy(false); }
  }

  if (!address) return null;
  return (
    <>
      <div className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: 14, boxShadow: low ? "inset 0 0 0 2px #F2B544" : undefined }}>
        <div style={{ flexGrow: 1 }}>
          <div style={{ fontWeight: 600 }}>{low ? "Low on gas" : "Gas on HyperEVM"}</div>
          <div className="num" style={{ fontSize: 13, color: "var(--muted)" }}>{hype.toFixed(4)} HYPE here · {(core.data ?? 0).toFixed(3)} HYPE on Hyperliquid spot</div>
        </div>
        <button onClick={() => setOpen(true)} disabled={!core.data} className={low ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 42, padding: "0 14px", fontSize: 13, opacity: core.data ? 1 : 0.5 }}>Top up</button>
      </div>
      {open && (
        <Sheet title="Top up gas from Hyperliquid" onClose={() => setOpen(false)} locked={busy}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
            <span>Hyperliquid spot {(core.data ?? 0).toFixed(4)} HYPE</span>
            <button onClick={() => setAmount(String(Math.floor((core.data ?? 0) * 1e4) / 1e4))} style={{ border: 0, background: "transparent", color: "var(--aqua-deep)", fontWeight: 600, cursor: "pointer", minHeight: 32 }}>Max</button>
          </div>
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="HYPE amount" className="num" style={{ width: "100%", minHeight: 52, fontSize: 22, borderRadius: 14, border: "1px solid var(--line-2)", padding: "0 14px", background: "var(--surface)", color: "var(--ink)" }} />
          <Notice tone="warn">Moves HYPE from your Hyperliquid spot balance to the same address on HyperEVM. Your wallet signs a Hyperliquid transfer message; no gas is needed for it.</Notice>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <button onClick={send} disabled={busy || qty <= 0 || qty > (core.data ?? 0)} className="btn btn-dark" style={{ minHeight: 50, opacity: busy || qty <= 0 || qty > (core.data ?? 0) ? 0.55 : 1 }}>{busy ? "Confirm in your wallet…" : qty > (core.data ?? 0) ? "More than your spot HYPE" : `Send ${qty || 0} HYPE to HyperEVM`}</button>
        </Sheet>
      )}
    </>
  );
}
