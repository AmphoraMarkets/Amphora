"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Mark, Wordmark } from "@/components/Mark";
import { Icon } from "@/components/Icon";
import { BrandIcon } from "@/components/BrandIcon";
import ThemeToggle from "@/components/app/ThemeToggle";

type Entry = { slug: string; title: string; group: string; description: string; keywords: string };
/** Old single-page anchors → new pages, so existing links keep working. */
const LEGACY: Record<string, string> = { overview: "", risk: "risk-engine", api: "api", v1: "api", borrow: "borrowing", earn: "earning", contracts: "contracts", sources: "data-sources", network: "data-sources" };
/** Two spaces, like a docs site with Guides and Developer docs. */
const TABS = [
  { id: "guides", label: "Guides", groups: ["Get started", "Borrow", "Earn", "Risk", "Teams"] },
  { id: "dev", label: "Developers", groups: ["Builders", "Reference"] }
] as const;
const GROUP_ICON: Record<string, string> = { "Get started": "launch", Borrow: "borrow", Earn: "earn", Risk: "protect", Teams: "safe", Builders: "sdk", Reference: "docs" };

/** Docs frame in the GitBook manner, in Amphora's own look: spaces, a collapsible tree, breadcrumbs, "On this page", page cards. */
export default function DocsShell({ index, groups, updated, children }: { index: Entry[]; groups: readonly string[]; updated: string; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const current = path.replace(/^\/docs\/?/, "");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toc, setToc] = useState<{ id: string; text: string }[]>([]);
  const [active, setActive] = useState("");
  const [tocOpen, setTocOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const input = useRef<HTMLInputElement>(null);

  const page = index.find((e) => e.slug === current);
  const tab = TABS.find((t) => page && (t.groups as readonly string[]).includes(page.group)) ?? TABS[0];
  const shown = groups.filter((g) => (tab.groups as readonly string[]).includes(g));

  useEffect(() => { // legacy anchors
    if (current === "" && window.location.hash) { const s = LEGACY[window.location.hash.slice(1)]; if (s !== undefined && s !== "") router.replace(`/docs/${s}`); }
  }, [current, router]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); } if (e.key === "Escape") { setOpen(false); setMenu(false); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 10); }, [open]);
  useEffect(() => {
    setMenu(false); setTocOpen(false);
    const hs = [...document.querySelectorAll<HTMLElement>("article [data-toc]")];
    setToc(hs.map((h) => ({ id: h.id, text: h.dataset.toc ?? h.textContent ?? "" })));
    const io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (v) setActive(v.target.id); }, { rootMargin: "-80px 0px -70% 0px" });
    hs.forEach((h) => io.observe(h)); return () => io.disconnect();
  }, [path]);
  useEffect(() => {
    if (!menu) return;
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [menu]);

  const hits = useMemo(() => {
    const t = q.trim().toLowerCase(); if (!t) return index;
    return index.map((e) => ({ e, s: (e.title.toLowerCase().includes(t) ? 3 : 0) + (e.keywords.toLowerCase().includes(t) ? 2 : 0) + (e.description.toLowerCase().includes(t) ? 1 : 0) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.e);
  }, [q, index]);
  const flat = groups.flatMap((g) => index.filter((e) => e.group === g));
  const i = flat.findIndex((e) => e.slug === current);
  const prev = i > 0 ? flat[i - 1] : null, next = i >= 0 && i < flat.length - 1 ? flat[i + 1] : null;
  const href = (s: string) => (s ? `/docs/${s}` : "/docs");
  const firstOf = (t: (typeof TABS)[number]) => index.find((e) => e.group === t.groups[0])?.slug ?? "";
  const copyLink = async () => { try { await navigator.clipboard.writeText(window.location.href.split("#")[0]); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} };
  const when = (() => { const d = new Date(updated); return isNaN(+d) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); })();

  const tabs = (stretch = false) => (
    <div role="tablist" aria-label="Docs spaces" style={{ display: "flex", gap: 4, ...(stretch ? { padding: 4, borderRadius: 10, background: "var(--surface-2)" } : {}) }}>
      {TABS.map((t) => (
        <Link key={t.id} role="tab" aria-selected={t.id === tab.id} href={href(firstOf(t))} className="docs-tab" data-stretch={stretch || undefined}>{t.label}</Link>
      ))}
    </div>
  );

  const searchBtn = (wide: boolean) => (
    <button onClick={() => setOpen(true)} className="docs-search" data-wide={wide || undefined} aria-label="Search docs (⌘K)">
      <Icon name="search" size={15} />{wide && <><span style={{ flex: 1, textAlign: "left" }}>Search</span><kbd className="num">⌘K</kbd></>}
    </button>
  );

  const side = (
    <nav aria-label="Docs" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {shown.map((g) => {
        const closed = shut[g] && !index.some((e) => e.group === g && e.slug === current);
        return (
          <div key={g}>
            <button onClick={() => setShut({ ...shut, [g]: !shut[g] })} aria-expanded={!closed} className="docs-group">
              <BrandIcon name={GROUP_ICON[g] ?? "docs"} size={17} /><span style={{ flex: 1 }}>{g}</span>
              <span style={{ display: "grid", transform: closed ? "rotate(-90deg)" : "none", transition: "transform .2s" }}><Icon name="chevron" size={14} /></span>
            </button>
            {!closed && (
              <div style={{ marginLeft: 15, paddingLeft: 10, borderLeft: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 1, margin: "2px 0 8px 15px" }}>
                {index.filter((e) => e.group === g).map((e) => (
                  <Link key={e.slug} href={href(e.slug)} aria-current={e.slug === current ? "page" : undefined} className="docs-link">{e.title}</Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="docs-root">
      <header className="docs-top">
        <div style={{ maxWidth: 1400, margin: "0 auto", display: "flex", alignItems: "center", gap: 10, height: 60, padding: "0 16px" }}>
          <button className="icon-btn docs-sm" onClick={() => setMenu(true)} aria-label="Docs menu" aria-expanded={menu}><Icon name="menu" size={20} /></button>
          <Link href="/" aria-label="Amphora home" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}><Mark size={22} id="dk" /><Wordmark size={20} /></Link>
          <span className="docs-chip">Docs</span>
          <div className="docs-lg" style={{ marginLeft: 18 }}>{tabs()}</div>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            <span className="docs-lg">{searchBtn(true)}</span>
            <span className="docs-sm">{searchBtn(false)}</span>
            <span className="docs-lg"><ThemeToggle /></span>
            <Link prefetch={false} href="/app" className="btn btn-dark docs-lg" style={{ minHeight: 38, padding: "0 16px", fontSize: 14, borderRadius: 10 }}>Open app</Link>
          </div>
        </div>
      </header>

      {menu && <div className="app-scrim docs-sm" onClick={() => setMenu(false)} aria-hidden />}
      <aside className="app-drawer docs-sm" data-open={menu || undefined} aria-label="Docs menu" aria-hidden={!menu} inert={!menu || undefined}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 10px 12px 16px" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}><Mark size={22} id="dm" /><Wordmark size={20} /><span className="docs-chip">Docs</span></span>
          <button onClick={() => setMenu(false)} aria-label="Close menu" className="icon-btn"><Icon name="close" size={18} /></button>
        </div>
        <div style={{ padding: "0 12px 12px" }}>{tabs(true)}</div>
        <div style={{ flex: 1, overflowY: "auto", padding: "0 12px 16px" }}>{side}</div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "12px 14px", borderTop: "1px solid var(--line)" }}>
          <Link prefetch={false} href="/app" className="btn btn-dark" style={{ minHeight: 40, padding: "0 16px", fontSize: 14, borderRadius: 10, flex: 1 }}>Open app</Link>
          <ThemeToggle />
        </div>
      </aside>

      <div className="docs-body">
        <aside className="docs-side docs-lg">{side}</aside>
        <main className="docs-main">
          <div className="docs-crumbs">
            <Link href="/docs">Docs</Link>
            {page && <><span aria-hidden>/</span><span>{page.group}</span></>}
            {page && <><span aria-hidden>/</span><span style={{ color: "var(--ink)" }}>{page.title}</span></>}
          </div>
          {i >= 0 && (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                <h1 className="docs-h1">{flat[i].title}</h1>
                <button onClick={copyLink} className="docs-action" aria-label="Copy link to this page"><Icon name="link" size={14} /><span className="docs-lg">{copied ? "Copied" : "Copy link"}</span>{copied && <span className="docs-sm">✓</span>}</button>
              </div>
              <p className="docs-lead">{flat[i].description}</p>
            </>
          )}
          {toc.length > 0 && (
            <div className="docs-sm" style={{ margin: "0 0 18px", border: "1px solid var(--line)", borderRadius: 12 }}>
              <button onClick={() => setTocOpen(!tocOpen)} aria-expanded={tocOpen} className="docs-group" style={{ padding: "12px 14px" }}>
                <Icon name="menu" size={15} /><span style={{ flex: 1 }}>On this page</span>
                <span style={{ display: "grid", transform: tocOpen ? "rotate(180deg)" : "none" }}><Icon name="chevron" size={14} /></span>
              </button>
              {tocOpen && <div style={{ padding: "0 14px 12px" }}>{toc.map((t) => <a key={t.id} href={`#${t.id}`} onClick={() => setTocOpen(false)} className="docs-toc">{t.text}</a>)}</div>}
            </div>
          )}
          <article key={path} className="docs-article route-in">{children}</article>
          <div className="docs-pager">
            {prev ? <Link href={href(prev.slug)} className="docs-card"><span>Previous</span><b>← {prev.title}</b></Link> : <span />}
            {next ? <Link href={href(next.slug)} className="docs-card" style={{ textAlign: "right" }}><span>Next</span><b>{next.title} →</b></Link> : <span />}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginTop: 20, fontSize: 13, color: "var(--muted)" }}>
            {when && <span>Last updated {when}</span>}
            <a href="https://github.com/AmphoraMarkets/Amphora/blob/main/components/docs/content.tsx" target="_blank" rel="noreferrer" style={{ color: "var(--muted)" }}>Suggest an edit on GitHub</a>
          </div>
        </main>
        <aside className="docs-onpage docs-xl">
          {toc.length > 0 && <>
            <div style={{ fontSize: 12, fontWeight: 650, color: "var(--ink)", marginBottom: 10, display: "flex", alignItems: "center", gap: 6 }}><Icon name="menu" size={14} />On this page</div>
            <div style={{ borderLeft: "1px solid var(--line)" }}>
              {toc.map((t) => <a key={t.id} href={`#${t.id}`} className="docs-toc" data-on={active === t.id || undefined}>{t.text}</a>)}
            </div>
          </>}
        </aside>
      </div>

      {open && (
        <div role="dialog" aria-label="Search docs" onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(0,0,0,0.55)", display: "flex", justifyContent: "center", alignItems: "flex-start", paddingTop: "12vh" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(620px, 92vw)", borderRadius: 14, background: "var(--surface)", border: "1px solid var(--line)", boxShadow: "0 30px 80px rgba(0,0,0,0.4)", overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 16px", borderBottom: "1px solid var(--line)", color: "var(--muted)" }}>
              <Icon name="search" size={17} />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the docs" onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { router.push(href(hits[0].slug)); setOpen(false); } }} style={{ flex: 1, border: 0, padding: "16px 0", fontSize: 16, outline: "none", background: "transparent", color: "var(--ink)" }} />
              <kbd className="num" style={{ fontSize: 11, border: "1px solid var(--line)", borderRadius: 5, padding: "1px 6px" }}>Esc</kbd>
            </div>
            <div style={{ maxHeight: "55vh", overflowY: "auto", padding: 6 }}>
              {hits.length === 0 && <div style={{ padding: 16, color: "var(--muted)", fontSize: 14 }}>No match. Try the <Link href="/help">Help center</Link>.</div>}
              {hits.map((e) => <Link key={e.slug} href={href(e.slug)} onClick={() => setOpen(false)} className="docs-hit"><div style={{ fontSize: 12, color: "var(--muted)" }}>{e.group}</div><div style={{ fontWeight: 600 }}>{e.title}</div><div style={{ fontSize: 13, color: "var(--muted)" }}>{e.description}</div></Link>)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
