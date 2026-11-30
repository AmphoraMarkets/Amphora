import type { Metadata } from "next";

export const metadata: Metadata = { title: "Receive a loan", description: "Accept a loan another wallet wants to hand to this one.", robots: { index: false } };

export default function Layout({ children }: { children: React.ReactNode }) { return children; }
