"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Mark } from "../Mark";

const Static = ({ size }: { size: number }) => <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: size }}><Mark size={size * 0.42} id="ld" title="Amphora glass vessel" /></div>;

const Vessel3D = dynamic(() => import("../Vessel3D"), { ssr: false, loading: () => <Static size={480} /> });

/**
 * The 3D vessel loads after the page is idle, and only where it will run smoothly:
 * low-memory or low-core devices, data saver and reduced motion keep the static mark.
 */
export default function HeroVessel({ size = 480, fill = 0.62 }: { size?: number; fill?: number }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    const capable = (nav.hardwareConcurrency ?? 4) >= 4 && (nav.deviceMemory ?? 4) >= 4 && !nav.connection?.saveData && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!capable) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const start = () => setGo(true);
    if (w.requestIdleCallback) w.requestIdleCallback(start, { timeout: 2500 }); else setTimeout(start, 1200);
  }, []);
  return go ? <Vessel3D size={size} fill={fill} /> : <Static size={size} />;
}
