import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Elysium", template: "%s · Amphora" },
  description: "Bridge HYPE between HyperEVM and Elysium, and see which Elysium tokens have enough liquidity to be used as collateral.",
  alternates: { canonical: "/app/elysium" }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
