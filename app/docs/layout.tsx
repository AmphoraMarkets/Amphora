import { execSync } from "node:child_process";
import DocsShell from "@/components/docs/DocsShell";
import { GROUPS, searchIndex } from "@/components/docs/content";

/** When the docs text last changed: from git where the build has history, else the build date. */
function lastUpdated() {
  try { const d = execSync("git log -1 --format=%cI -- components/docs/content.tsx", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); if (d) return d; } catch {}
  return new Date().toISOString();
}

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return <DocsShell index={searchIndex()} groups={GROUPS} updated={lastUpdated()}>{children}</DocsShell>;
}
