import DocsShell from "@/components/docs/DocsShell";
import { GROUPS, searchIndex } from "@/components/docs/content";

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return <DocsShell index={searchIndex()} groups={GROUPS}>{children}</DocsShell>;
}
