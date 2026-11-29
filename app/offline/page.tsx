import type { Metadata } from "next";
import { Mark } from "@/components/Mark";

export const metadata: Metadata = { title: "Offline", robots: { index: false } };

export default function Offline() {
  return (
    <main style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 24, textAlign: "center" }}>
      <Mark size={56} id="off" />
      <h1 className="serif" style={{ margin: 0, fontSize: 44 }}>You&apos;re offline.</h1>
      <p style={{ margin: 0, maxWidth: 360, fontSize: 16, lineHeight: 1.6, color: "var(--ink-2)" }}>Amphora shows live rates and positions, so it needs a connection. Your funds are untouched; reconnect and pull to refresh.</p>
    </main>
  );
}
