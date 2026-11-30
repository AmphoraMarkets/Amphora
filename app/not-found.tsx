import Link from "next/link";
import { Mark } from "@/components/Mark";

export default function NotFound() {
  return (
    <div style={{ minHeight: "70vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, padding: 24, textAlign: "center" }}>
      <Mark size={110} id="nf" level={118} title="An empty vessel" />
      <div className="label">Error 404</div>
      <h1 className="serif" style={{ margin: 0, fontSize: "clamp(44px, 7vw, 72px)", lineHeight: 1 }}>This vessel is <em className="grad">empty.</em></h1>
      <p style={{ margin: 0, fontSize: 16, color: "var(--ink-2)" }}>The page you were looking for does not exist.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
        <Link href="/" className="btn btn-ghost">Home</Link>
        <Link prefetch={false} href="/app" className="btn btn-dark">Open app</Link>
      </div>
    </div>
  );
}
