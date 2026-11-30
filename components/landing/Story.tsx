"use client";

import { useEffect, useRef, useState } from "react";

const BODY = "M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z";
function wave(y: number) {
  let d = `M-40 ${y}`;
  for (let i = 0; i < 10; i++) { const x = -40 + i * 20; d += ` Q ${x + 5} ${y - 4} ${x + 10} ${y} Q ${x + 15} ${y + 4} ${x + 20} ${y}`; }
  return d + " V 160 H -40 Z";
}

export type Chapter = { n: string; title: string; body: string; visual: React.ReactNode };

export default function Story({ chapters }: { chapters: Chapter[] }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  const lvl = [22, 2, -20][active] ?? 22;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 40, alignItems: "flex-start" }}>
      <div style={{ flex: "1 1 320px", position: "sticky", top: 88, zIndex: 2, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, padding: "18px 0", borderRadius: 28, background: "radial-gradient(circle at 50% 45%, rgba(201,195,255,0.35), rgba(247,250,250,0) 70%)" }}>
        <svg viewBox="0 0 120 146" width="200" height="243" role="img" aria-label={`Vessel fills as the story progresses: chapter ${active + 1} of 3`}>
          <defs>
            <linearGradient id="sv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6AE6CF" /><stop offset="1" stopColor="#0F6E5E" /></linearGradient>
            <clipPath id="svc"><path d={BODY} /></clipPath>
          </defs>
          <ellipse cx="60" cy="139" rx="28" ry="3.5" fill="#14213D" fillOpacity="0.12" />
          <path d="M51 22 C37 21 32 34 38 47 M69 22 C83 21 88 34 82 47" fill="none" stroke="#14213D" strokeWidth="5" strokeLinecap="round" />
          <path d={BODY} fill="#fff" fillOpacity="0.75" />
          <g clipPath="url(#svc)">
            <g style={{ transform: `translateY(${lvl}px)`, transition: "transform .9s cubic-bezier(.2,.7,.2,1)" }}>
              <g>
                <animateTransform attributeName="transform" type="translate" from="0 0" to="20 0" dur="2.6s" repeatCount="indefinite" />
                <path d={wave(70)} fill="url(#sv)" />
              </g>
            </g>
          </g>
          <path d={BODY} fill="none" stroke="#14213D" strokeWidth="3.2" />
          <path d="M36 58 C31 70 32 86 40 99" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="4" strokeLinecap="round" />
          <path d="M52 16 L68 16 L67 39 L53 39 Z" fill="#fff" stroke="#14213D" strokeWidth="3" />
          <rect x="41" y="8" width="38" height="9" rx="4.5" fill="#14213D" />
          <path d="M54 120 L66 120 L64 130 L56 130 Z" fill="#14213D" />
          <rect x="50" y="129" width="20" height="5" rx="2.5" fill="#14213D" />
        </svg>
        <div className="num" style={{ fontSize: 14, color: "var(--muted)" }}>0{active + 1} / 03</div>
      </div>
      <div style={{ flex: "1.3 1 420px", display: "flex", flexDirection: "column", gap: 16 }}>
        {chapters.map((c, i) => (
          <button
            key={c.n}
            ref={(el) => { refs.current[i] = el; }}
            data-i={i}
            onClick={() => setActive(i)}
            style={{
              fontFamily: "inherit", textAlign: "left", border: 0, cursor: "pointer", borderRadius: 24, padding: 26,
              display: "flex", flexDirection: "column", gap: 10, color: "var(--ink)", minHeight: 44,
              transition: "background .35s, box-shadow .35s, opacity .35s",
              background: active === i ? "rgba(255,255,255,0.92)" : "transparent",
              // Inactive cards stay fully opaque (fading them dropped text below readable contrast); the active one is lifted instead.
              opacity: 1,
              boxShadow: active === i ? "0 14px 36px rgba(20,33,61,0.08), inset 0 0 0 1px #fff" : "none"
            }}
          >
            <span className="num" style={{ fontSize: 13, color: "var(--aqua-deep)", fontWeight: 600 }}>{c.n}</span>
            <span className="serif" style={{ fontSize: "clamp(30px, 3.4vw, 44px)", lineHeight: 1.04 }}>{c.title}</span>
            <span style={{ fontSize: 16, lineHeight: 1.55, color: "var(--ink-2)" }}>{c.body}</span>
            {c.visual}
          </button>
        ))}
      </div>
    </div>
  );
}
