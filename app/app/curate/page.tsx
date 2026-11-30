"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { PageTitle } from "@/components/app/ui";
const CreateMarket = dynamic(() => import("@/components/app/CreateMarket"), { ssr: false });
const CreateVault = dynamic(() => import("@/components/app/CreateVault"), { ssr: false });

export default function Curate() {
  const [tab, setTab] = useState<"market" | "vault">("vault");
  return (
    <div style={{ maxWidth: 720, display: "flex", flexDirection: "column", gap: 14 }}>
      <PageTitle eyebrow="Curator tools" title="Build on Morpho" sub="Create a lending market or your own vault, checked against Amphora's depth-based risk data before you sign." />
      <div role="tablist" style={{ display: "flex", gap: 6 }}>
        {([["vault", "Create a vault"], ["market", "Create a market"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={tab === k ? "btn btn-dark" : "btn btn-ghost"} style={{ minHeight: 42, flex: 1 }}>{l}</button>)}
      </div>
      {tab === "vault" ? <CreateVault /> : <CreateMarket />}
    </div>
  );
}
