"use client";
import { useEffect, useRef, useState } from "react";

/** Number that glides to its new value and flashes when live data changes. */
export default function Ticker({ value, format, duration = 700 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const from = useRef(value);
  useEffect(() => {
    if (!Number.isFinite(value)) { setShown(value); return; }
    const start = from.current;
    if (start === value) return;
    setFlash(value > start ? "up" : "down");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = reduce ? 1 : Math.min(1, (t - t0) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(start + (value - start) * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else { from.current = value; setTimeout(() => setFlash(null), 500); }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return (
    <span style={{ transition: "color .5s, background .5s", borderRadius: 6, padding: "0 2px", margin: "0 -2px", background: flash === "up" ? "rgba(34,179,154,0.14)" : flash === "down" ? "rgba(224,112,79,0.12)" : "transparent" }}>
      {format(shown)}
    </span>
  );
}
