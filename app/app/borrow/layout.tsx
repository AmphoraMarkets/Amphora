import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Borrow", template: "%s · Amphora" },
  description: "Compare live borrow rates for HYPE, kHYPE, BTC and ETH across HyperLend, HypurrFi and Felix, with a safe LTV set by real order-book depth.",
  alternates: { canonical: "/app/borrow" },
  openGraph: { title: "Borrow · Amphora", description: "Compare live borrow rates for HYPE, kHYPE, BTC and ETH across HyperLend, HypurrFi and Felix, with a safe LTV set by real order-book depth." }
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
