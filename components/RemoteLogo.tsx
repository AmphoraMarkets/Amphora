"use client";
import { useState, type ReactNode } from "react";

/** A logo served by /api/logo/<name>; shows the given fallback (a monogram) until it loads, and for good if it fails. */
export function RemoteLogo({ name, size, children }: { name: string; size: number; children: ReactNode }) {
  const [state, setState] = useState<"loading" | "ok" | "fail">("loading");
  if (state === "fail") return <>{children}</>;
  return (
    <span style={{ position: "relative", width: size, height: size, flexShrink: 0, display: "inline-flex" }}>
      {state === "loading" && <span style={{ position: "absolute", inset: 0 }}>{children}</span>}
      <img
        src={`/api/logo/${encodeURIComponent(name)}`}
        alt={`${name} logo`}
        width={size}
        height={size}
        loading="lazy"
        onLoad={() => setState("ok")}
        onError={() => setState("fail")}
        style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", background: "#fff", boxShadow: "0 0 0 2px #fff", opacity: state === "ok" ? 1 : 0 }}
      />
    </span>
  );
}
