"use client";
import type { Connector } from "wagmi";
import { Sheet } from "./Sheet";

const NICE: Record<string, string> = { injected: "Browser wallet", walletConnect: "WalletConnect", coinbaseWalletSDK: "Coinbase Wallet" };
const SUB: Record<string, string> = { walletConnect: "Any mobile wallet: scan a QR code or open the app", coinbaseWalletSDK: "Coinbase app or smart wallet" };

/** Lists detected browser wallets first (EIP-6963), then WalletConnect and Coinbase Wallet. */
export default function WalletPicker({ connectors, onPick, onClose }: { connectors: readonly Connector[]; onPick: (c: Connector) => void; onClose: () => void }) {
  const detected = connectors.filter((c) => c.type === "injected" && c.id !== "injected");
  const generic = connectors.find((c) => c.id === "injected");
  const others = connectors.filter((c) => c.type !== "injected");
  const list = [...detected, ...(detected.length === 0 && generic ? [generic] : []), ...others];
  return (
    <Sheet title="Connect a wallet" onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {list.map((c) => (
          <button key={c.uid} onClick={() => onPick(c)} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "8px 12px", borderRadius: 16, border: 0, cursor: "pointer", textAlign: "left", background: "var(--surface-2)", color: "var(--ink)" }}>
            {c.icon ? <img src={c.icon} alt="" width={32} height={32} style={{ borderRadius: 8 }} /> : <span aria-hidden style={{ width: 32, height: 32, borderRadius: 8, background: c.id === "walletConnect" ? "#3B99FC" : c.id === "coinbaseWalletSDK" ? "#0052FF" : "#14213D", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 13 }}>{c.id === "walletConnect" ? "WC" : c.id === "coinbaseWalletSDK" ? "C" : "W"}</span>}
            <span style={{ flexGrow: 1 }}>
              <span style={{ display: "block", fontWeight: 600 }}>{NICE[c.id] ?? c.name}</span>
              {SUB[c.id] && <span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>{SUB[c.id]}</span>}
              {c.id === "injected" && <span style={{ display: "block", fontSize: 12, color: "var(--muted)" }}>Rabby, MetaMask, OKX and other extensions</span>}
            </span>
          </button>
        ))}
      </div>
      <p style={{ margin: 0, fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>{others.some((c) => c.id === "walletConnect") ? "On a phone, pick WalletConnect or open Amphora in your wallet app's built-in browser." : "On a phone, open Amphora in your wallet app's built-in browser (Rabby, MetaMask, OKX)."}</p>
    </Sheet>
  );
}
