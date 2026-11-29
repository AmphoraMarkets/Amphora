import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "History", template: "%s · Amphora" },
  description: "Your Hyperliquid PnL, fees and funding, lending interest, and every transaction signed through Amphora.",
  alternates: { canonical: "/app/history" }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
