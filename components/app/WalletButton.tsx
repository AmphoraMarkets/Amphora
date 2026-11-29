"use client";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { useEffect, useState } from "react";
import { track } from "./track";
import WalletPicker from "./WalletPicker";

export default function WalletButton({ light = false }: { light?: boolean }) {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const [mounted, setMounted] = useState(false);
  const [picker, setPicker] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!address) return;
    try { const k = `amphora-seen-${address.toLowerCase()}`; if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); } catch {}
    track({ type: "connect", address });
  }, [address]);
  if (!mounted) return <span style={{ width: 120, height: 44 }} />;
  if (isConnected && address) {
    return (
      <button onClick={() => disconnect()} title="Disconnect" aria-label={`Wallet ${address}. Tap to disconnect`}
        style={{ display: "flex", alignItems: "center", gap: 8, border: 0, background: "var(--surface)", borderRadius: 999, padding: "4px 12px 4px 4px", minHeight: 44, cursor: "pointer", boxShadow: "0 2px 10px rgba(20,33,61,0.08), inset 0 0 0 1px var(--line)", color: "var(--ink)" }}>
        <span style={{ width: 30, height: 30, borderRadius: "50%", background: "conic-gradient(from 120deg, #22B39A, #9AF2E1, #14213D, #22B39A)" }} />
        <span className="num" style={{ fontSize: 13, fontWeight: 600 }}>{address.slice(0, 4)}…{address.slice(-2)}</span>
      </button>
    );
  }
  return (
    <>
      <button className={light ? "btn btn-light" : "btn btn-dark"} style={{ minHeight: 44, padding: "0 18px", fontSize: 15 }} disabled={isPending}
        onClick={() => setPicker(true)} title={error?.message}>
        {isPending ? "Connecting…" : "Connect"}
      </button>
      {picker && <WalletPicker connectors={connectors} onPick={(c) => { setPicker(false); connect({ connector: c }); }} onClose={() => setPicker(false)} />}
    </>
  );
}
