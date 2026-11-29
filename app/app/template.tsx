/** Soft rise between app pages (CSS only). No opacity fade: server HTML stays visible before hydration (better LCP). */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
