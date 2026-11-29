import { ImageResponse } from "next/og";
import { MARK, ogFonts } from "@/lib/ogKit";

export const alt = "Amphora · Credit that knows the market";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OG() {
  const fonts = await ogFonts();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "linear-gradient(135deg, #F7FAFA 0%, #E6F7F3 45%, #ECE9FF 100%)" }}>
        {Array.from({ length: 14 }, (_, i) => (
          <div key={i} style={{ position: "absolute", left: 0, right: 0, top: 440 + i * 14, height: 2, background: `rgba(${92 + i * 3},${200 - i * 5},${214 + i * 2},${0.22 + i * 0.03})`, display: "flex" }} />
        ))}
        <div style={{ display: "flex", flexDirection: "column", padding: "64px 72px", gap: 16, width: 780 }}>
          <div style={{ display: "flex", fontSize: 32, color: "#0E1B2E", fontWeight: 700, letterSpacing: -1 }}>amphora<span style={{ color: "#22B39A" }}>.</span></div>
          <div style={{ display: "flex", flexDirection: "column", fontFamily: "Serif", fontSize: 108, lineHeight: 0.92, color: "#0E1B2E" }}>
            <span>Credit that</span>
            <span style={{ display: "flex" }}><span style={{ color: "#1FB5A6", fontStyle: "italic" }}>knows</span>&nbsp;the</span>
            <span>market.</span>
          </div>
          <div style={{ display: "flex", fontSize: 26, color: "#3C4A63" }}>Depth-aware credit and yield on Elysium</div>
        </div>
        <div style={{ position: "absolute", right: 90, top: 90, width: 340, height: 420, borderRadius: 999, background: "radial-gradient(circle, rgba(106,230,207,0.5), rgba(201,195,255,0.0) 70%)", display: "flex" }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={300} height={365} src={`data:image/svg+xml;base64,${Buffer.from(MARK).toString("base64")}`} style={{ position: "absolute", right: 110, top: 120 }} />
      </div>
    ),
    { ...size, fonts }
  );
}
