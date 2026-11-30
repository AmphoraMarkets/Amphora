"use client";

import { useEffect } from "react";

/** Smooth wheel scrolling on desktop only (touch already scrolls natively), loaded after the page is interactive. */
export default function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !window.matchMedia("(pointer: fine)").matches) return;
    let raf = 0, stop = false;
    let lenis: { raf: (t: number) => void; destroy: () => void } | null = null;
    const t = window.setTimeout(async () => {
      const { default: Lenis } = await import("lenis");
      if (stop) return;
      lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
      const loop = (n: number) => { lenis?.raf(n); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    }, 1200);
    return () => { stop = true; clearTimeout(t); cancelAnimationFrame(raf); lenis?.destroy(); };
  }, []);
  return null;
}
