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
            {c.icon ? <img src={c.icon} alt="" width={32} height={32} style={{ borderRadius: 8 }} />
              : c.id === "walletConnect" ? <img src="/wallets/wallet-connect.svg" alt="" width={32} height={32} style={{ borderRadius: 8 }} />
              : c.id === "coinbaseWalletSDK" ? <img src="/wallets/coinbase.svg" alt="" width={32} height={32} style={{ borderRadius: 8 }} />
              : (
                // Generic browser wallet: the three extensions people use most, stacked.
                <span aria-hidden style={{ position: "relative", width: 32, height: 32, flex: "none" }}>
                  <img src="/wallets/rabby.svg" alt="" width={20} height={20} style={{ position: "absolute", left: 0, top: 0, borderRadius: 6, boxShadow: "0 0 0 2px var(--surface-2)" }} />
                  <img src="/wallets/metamask.svg" alt="" width={20} height={20} style={{ position: "absolute", right: 0, top: 4, borderRadius: 6, boxShadow: "0 0 0 2px var(--surface-2)" }} />
                  <img src="/wallets/okx.svg" alt="" width={20} height={20} style={{ position: "absolute", left: 6, bottom: 0, borderRadius: 6, boxShadow: "0 0 0 2px var(--surface-2)" }} />
                </span>
              )}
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
