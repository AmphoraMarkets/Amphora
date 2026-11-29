"use client";
import { useEffect, useRef, useState } from "react";

/** Renders children only once the placeholder is near the viewport, so below-the-fold panels cost nothing at load. */
export default function LazyMount({ children, h = 240, margin = "300px" }: { children: React.ReactNode; h?: number; margin?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setShow(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setShow(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [margin]);
  return show ? <>{children}</> : <div ref={ref} className="shim" style={{ height: h, borderRadius: 22 }} aria-hidden />;
}
