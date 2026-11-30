"use client";
import { usePathname } from "next/navigation";
import SiteNav from "@/components/landing/SiteNav";

/** The top bar on every public page. The app, docs and embeds have their own chrome. */
const OWN_CHROME = [/^\/app(\/|$)/, /^\/embed(\/|$)/, /^\/docs(\/|$)/, /^\/stats(\/|$)/];
export function PublicNav() {
  const path = usePathname() ?? "/";
  return OWN_CHROME.some((r) => r.test(path)) ? null : <SiteNav />;
}
export function usePublicChrome() {
  const path = usePathname() ?? "/";
  return !OWN_CHROME.some((r) => r.test(path));
}
