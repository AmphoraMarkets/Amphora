"use client";
import { useQuery } from "@tanstack/react-query";
import { depthFromBook, type Depth } from "@/lib/risk";
import type { L2Book } from "@/lib/hl";
import { usd } from "@/lib/format";

export default function DepthLadder({ coin, initial }: { coin: string; initial: Depth[] }) {
  const { data } = useQuery({
    queryKey: ["book", coin],
    queryFn: async () => depthFromBook((await (await fetch(`/api/book/${encodeURIComponent(coin)}`)).json()) as L2Book[]).depth,
    refetchInterval: 5000,
    initialData: initial
  });
  const max = Math.max(data[data.length - 1].bidUsd, data[data.length - 1].askUsd, 1);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
      {(["bid", "ask"] as const).map((side) => (
        <div key={side} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: side === "bid" ? "var(--aqua-ink)" : "var(--navy)", textAlign: side === "bid" ? "left" : "right" }}>{side === "bid" ? "Bids" : "Asks"}</div>
          {data.map((d) => {
            const v = side === "bid" ? d.bidUsd : d.askUsd;
            return (
              <div key={d.band} style={{ display: "flex", alignItems: "center", gap: 6, flexDirection: side === "bid" ? "row" : "row-reverse" }}>
                <span className="num" style={{ fontSize: 11, color: "var(--muted)", width: 40, textAlign: side === "bid" ? "left" : "right" }}>{side === "bid" ? "−" : "+"}{d.band * 100}%</span>
                <div style={{ flexGrow: 1, display: "flex", justifyContent: side === "bid" ? "flex-start" : "flex-end" }}>
                  <div style={{ height: 14, width: `${(v / max) * 100}%`, borderRadius: 4, background: side === "bid" ? "#22B39A" : "#9AB2C9", transition: "width .6s" }} />
                </div>
                <span className="num" style={{ fontSize: 11, fontWeight: 600, width: 56, textAlign: side === "bid" ? "right" : "left" }}>{usd(v, true)}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
