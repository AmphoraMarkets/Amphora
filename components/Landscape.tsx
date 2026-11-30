"use client";

import { useEffect, useRef } from "react";

/** Animated order-book landscape: rows of depth lines that swell around a central peak. */
export default function Landscape({ variant = "light", peakX = 0.5, top = 0.56 }: { variant?: "light" | "dark"; peakX?: number; top?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(c);
    // Draw one still frame now; start moving only once the page is idle, at ~30 fps, so the first seconds stay free for input.
    const small = window.matchMedia("(max-width: 720px)").matches;
    let last = 0, live = false;
    const draw = (now = 0) => {
      if (live) raf = requestAnimationFrame(draw);
      if (!visible || (live && now - last < 33)) return;
      last = now;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const t = reduce ? 0 : performance.now() / 1000;
      const rows = variant === "dark" ? 30 : 38;
      for (let row = 0; row < rows; row++) {
        const z = row / rows;
        const y0 = h * top + row * (h * (variant === "dark" ? 0.022 : 0.012));
        g.beginPath();
        for (let x = 0; x <= w; x += small ? 12 : 8) {
          const u = x / w - peakX;
          const peak = Math.exp(-u * u * (variant === "dark" ? 14 : 9)) * h * (variant === "dark" ? 0.25 : 0.16) * (0.75 + 0.25 * Math.sin(t * 0.7 + row * 0.22));
          const n = Math.sin(x * 0.012 + t * 0.9 + row * 0.35) * 9 * (1 - z) + Math.cos(x * 0.027 - t * 0.6) * 4;
          const y = y0 - peak * (0.35 + z * 0.9) - n;
          if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        if (variant === "dark") {
          g.strokeStyle = `rgba(106,230,207,${0.12 + z * 0.4})`;
        } else {
          const r = Math.round(92 + 48 * z), gg = Math.round(225 - 95 * z), b = Math.round(214 + 41 * z);
          g.strokeStyle = `rgba(${r},${gg},${b},${0.35 + z * 0.45})`;
        }
        g.lineWidth = 1.2;
        g.stroke();
      }
    };
    draw();
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const start = () => { if (!reduce) { live = true; raf = requestAnimationFrame(draw); } };
    const timer = idle ? idle.call(window, start, { timeout: 2500 }) : window.setTimeout(start, 1500);
    return () => { cancelAnimationFrame(raf); if (!idle) clearTimeout(timer); live = false; io.disconnect(); };
  }, [variant, peakX, top]);
  return <canvas ref={ref} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />;
}
