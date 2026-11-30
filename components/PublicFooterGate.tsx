"use client";
import { usePublicChrome } from "./PublicChrome";

/** Shows the server-rendered footer only on public pages. */
export default function PublicFooterGate({ children }: { children: React.ReactNode }) {
  return usePublicChrome() ? <>{children}</> : null;
}
