import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Curator tools",
  description: "Create a Morpho market or your own Morpho vault on HyperEVM, checked against Amphora's depth-based risk data before you sign.",
  alternates: { canonical: "/app/curate" }
};

export default function Layout({ children }: { children: React.ReactNode }) { return children; }
