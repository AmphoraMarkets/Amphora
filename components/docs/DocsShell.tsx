"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";

type Entry = { slug: string; title: string; group: string; description: string; keywords: string };
/** Old single-page anchors → new pages, so existing links keep working. */
const LEGACY: Record<string, string> = { overview: "", risk: "risk-engine", api: "api", v1: "api", borrow: "borrowing", earn: "earning", contracts: "contracts", sources: "data-sources", network: "data-sources" };

/** Mintlify-style docs frame: top bar with ⌘K search, grouped sidebar, content, "On this page", prev/next. */
export default function DocsShell({ index, groups, children }: { index: Entry[]; groups: readonly string[]; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const current = path.replace(/^\/docs\/?/, "");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toc, setToc] = useState<{ id: string; text: string }[]>([]);
  const [active, setActive] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { // legacy anchors
    if (current === "" && window.location.hash) { const s = LEGACY[window.location.hash.slice(1)]; if (s !== undefined && s !== "") router.replace(`/docs/${s}`); }
  }, [current, router]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); } if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 10); }, [open]);
  useEffect(() => {
    setMenu(false);
    const hs = [...document.querySelectorAll<HTMLElement>("article [data-toc]")];
    setToc(hs.map((h) => ({ id: h.id, text: h.dataset.toc ?? h.textContent ?? "" })));
    const io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (v) setActive(v.target.id); }, { rootMargin: "-80px 0px -70% 0px" });
    hs.forEach((h) => io.observe(h)); return () => io.disconnect();
  }, [path]);

  const hits = useMemo(() => {
    const t = q.trim().toLowerCase(); if (!t) return index;
    return index.map((e) => ({ e, s: (e.title.toLowerCase().includes(t) ? 3 : 0) + (e.keywords.toLowerCase().includes(t) ? 2 : 0) + (e.description.toLowerCase().includes(t) ? 1 : 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.e);
  }, [q, index]);
  const flat = groups.flatMap((g) => index.filter((e) => e.group === g));
  const i = flat.findIndex((e) => e.slug === current);
  const prev = i > 0 ? flat[i - 1] : null, next = i >= 0 && i < flat.length - 1 ? flat[i + 1] : null;
  const href = (s: string) => (s ? `/docs/${s}` : "/docs");

  const side = (
    <nav aria-label="Docs" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {groups.map((g) => (
        <div key={g}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink)", marginBottom: 6 }}>{g}</div>
          {index.filter((e) => e.group === g).map((e) => {
            const on = e.slug === current;
            return <Link key={e.slug} href={href(e.slug)} aria-current={on ? "page" : undefined} style={{ display: "block", padding: "5px 10px", margin: "1px 0", borderRadius: 8, fontSize: 14, textDecoration: "none", color: on ? "var(--aqua-deep)" : "var(--ink-2)", background: on ? "var(--ok-bg)" : "transparent", fontWeight: on ? 600 : 450, borderLeft: on ? "2px solid var(--aqua)" : "2px solid transparent" }}>{e.title}</Link>;
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <header style={{ position: "sticky", top: 0, zIndex: 30, borderBottom: "1px solid var(--line)", background: "color-mix(in srgb, var(--bg) 88%, transparent)", backdropFilter: "blur(10px)" }}>
        <div style={{ maxWidth: 1320, margin: "0 auto", display: "flex", alignItems: "center", gap: 12, height: 60, padding: "0 16px" }}>
          <button className="show-sm" onClick={() => setMenu(!menu)} aria-label="Docs menu" style={{ border: 0, background: "transparent", fontSize: 20, cursor: "pointer", color: "var(--ink)" }}>☰</button>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={24} id="dk" /><Wordmark size={21} /></Link>
          <span style={{ fontSize: 13, color: "var(--muted)", borderLeft: "1px solid var(--line)", paddingLeft: 10 }}>Docs</span>
          <button onClick={() => setOpen(true)} style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, minWidth: 40, flex: "0 1 320px", padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--surface)", color: "var(--muted)", fontSize: 14, cursor: "pointer" }}>
            <Icon name="search" size={15} /><span className="hide-sm" style={{ flex: 1, textAlign: "left" }}>Search docs</span><kbd className="num hide-sm" style={{ fontSize: 11, border: "1px solid var(--line)", borderRadius: 5, padding: "1px 5px" }}>⌘K</kbd>
          </button>
          <Link prefetch={false} href="/app" className="btn btn-dark hide-sm" style={{ minHeight: 40, padding: "0 16px", fontSize: 14 }}>Open app</Link>
        </div>
      </header>
      {menu && <div className="show-sm" style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)", background: "var(--surface)" }}>{side}</div>}
      <div style={{ maxWidth: 1320, margin: "0 auto", display: "flex", gap: 40, padding: "0 16px" }}>
        <aside className="hide-sm" style={{ flex: "0 0 230px", position: "sticky", top: 60, alignSelf: "flex-start", maxHeight: "calc(100vh - 60px)", overflowY: "auto", padding: "28px 0" }}>{side}</aside>
        <main style={{ flex: "1 1 auto", minWidth: 0, maxWidth: 760, padding: "32px 0 80px" }}>
          {i >= 0 && current !== "" && <div style={{ fontSize: 13, color: "var(--aqua-deep)", fontWeight: 600, marginBottom: 6 }}>{flat[i].group}</div>}
          {i >= 0 && current !== "" && <><h1 style={{ margin: "0 0 6px", fontSize: 34, lineHeight: 1.15, letterSpacing: "-0.02em" }}>{flat[i].title}</h1><p style={{ margin: "0 0 24px", fontSize: 17, color: "var(--muted)" }}>{flat[i].description}</p></>}
          <article>{children}</article>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 40, paddingTop: 20, borderTop: "1px solid var(--line)" }}>
            {prev ? <Link href={href(prev.slug)} style={{ textDecoration: "none", color: "var(--ink)" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>← Previous</div><b>{prev.title}</b></Link> : <span />}
            {next ? <Link href={href(next.slug)} style={{ textDecoration: "none", color: "var(--ink)", textAlign: "right" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>Next →</div><b>{next.title}</b></Link> : <span />}
          </div>
        </main>
        <aside className="hide-sm" style={{ flex: "0 0 200px", position: "sticky", top: 60, alignSelf: "flex-start", padding: "32px 0" }}>
          {toc.length > 0 && <>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>On this page</div>
            {toc.map((t) => <a key={t.id} href={`#${t.id}`} style={{ display: "block", fontSize: 13, padding: "4px 0", textDecoration: "none", color: active === t.id ? "var(--aqua-deep)" : "var(--muted)", fontWeight: active === t.id ? 600 : 400 }}>{t.text}</a>)}
          </>}
        </aside>
      </div>
      {open && (
        <div role="dialog" aria-label="Search docs" onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(10,18,34,0.45)", display: "flex", justifyContent: "center", alignItems: "flex-start", paddingTop: "12vh" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(600px, 92vw)", borderRadius: 16, background: "var(--surface)", boxShadow: "0 30px 80px rgba(0,0,0,0.3)", overflow: "hidden" }}>
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: auto-protect, API, Safe, split borrow…" onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { router.push(href(hits[0].slug)); setOpen(false); } }} style={{ width: "100%", border: 0, borderBottom: "1px solid var(--line)", padding: "16px 18px", fontSize: 16, outline: "none", background: "transparent", color: "var(--ink)" }} />
            <div style={{ maxHeight: "50vh", overflowY: "auto", padding: 6 }}>
              {hits.length === 0 && <div style={{ padding: 16, color: "var(--muted)", fontSize: 14 }}>No match. Try the <Link href="/help">Help center</Link>.</div>}
              {hits.map((e) => <Link key={e.slug} href={href(e.slug)} onClick={() => setOpen(false)} style={{ display: "block", padding: "10px 12px", borderRadius: 10, textDecoration: "none", color: "var(--ink)" }}><div style={{ fontSize: 12, color: "var(--muted)" }}>{e.group}</div><div style={{ fontWeight: 600 }}>{e.title}</div><div style={{ fontSize: 13, color: "var(--muted)" }}>{e.description}</div></Link>)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
