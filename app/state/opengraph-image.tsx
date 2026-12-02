import { ImageResponse } from "next/og";
import { issue } from "@/lib/weekly";
import { within } from "@/lib/within";
import { markDataUri, ogFonts } from "@/lib/ogKit";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "State of HyperEVM Credit, by Amphora";

const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${Math.round(n)}`);
const COL: Record<string, [string, string]> = { A: ["#ddf5ef", "#0f6e5e"], B: ["#e4eefc", "#1d4fa8"], C: ["#fff1d6", "#7a4e00"], D: ["#fde7e2", "#9b2c16"] };

export default async function Image() {
  const r = await within(issue(), 30_000, null);
  const w = r?.week;
  const lenders = (w?.grades ?? []).filter((g) => g.kind === "lender").sort((a, b) => b.sizeUsd - a.sizeUsd).slice(0, 3);
  const hype = w?.cascade.find((c) => c.coin === "HYPE");
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: 64, background: "linear-gradient(135deg, #F3FBF8 0%, #EEF2FB 100%)", fontFamily: "Sans", color: "#14213D" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <img src={markDataUri()} width={44} height={54} alt="" />
        <div style={{ fontSize: 30, fontWeight: 800 }}>amphora</div>
        <div style={{ marginLeft: "auto", fontSize: 24, color: "#5B6478" }}>{w?.id ?? ""}</div>
      </div>
      <div style={{ fontFamily: "Serif", fontSize: 84, lineHeight: 1.02, letterSpacing: -4, marginTop: 34 }}>State of HyperEVM Credit</div>
      <div style={{ display: "flex", gap: 18, marginTop: 40 }}>
        {lenders.map((g) => <div key={g.key} style={{ display: "flex", alignItems: "center", gap: 14, background: "#fff", borderRadius: 22, padding: "16px 22px" }}><div style={{ display: "flex", width: 52, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", background: COL[g.grade]?.[0], color: COL[g.grade]?.[1], fontSize: 32, fontWeight: 800 }}>{g.grade}</div><div style={{ fontSize: 28, fontWeight: 800 }}>{g.name}</div></div>)}
      </div>
      <div style={{ display: "flex", gap: 40, marginTop: "auto", fontSize: 28, color: "#33405C" }}>
        <div style={{ display: "flex" }}>Bad debt {money(w?.badDebt.total ?? 0)}</div>
        <div style={{ display: "flex" }}>Oracles off {w?.oracles.off ?? 0}</div>
        {hype && <div style={{ display: "flex" }}>HYPE −20% sells {money(hype.at20)}</div>}
      </div>
    </div>,
    { ...size, fonts: await ogFonts() }
  );
}
