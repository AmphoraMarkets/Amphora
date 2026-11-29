"use client";
import { useState } from "react";
import { Icon } from "./Icon";

/** Post to X, copy the link, or download the card image. */
export default function ShareActions({ text, url, image }: { text: string; url: string; image: string }) {
  const [copied, setCopied] = useState(false);
  const x = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
      <a href={x} target="_blank" rel="noopener noreferrer" className="btn btn-dark" style={{ minHeight: 46 }}>Post on X <Icon name="ext" size={14} /></a>
      <button onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} }} className="btn btn-ghost" style={{ minHeight: 46 }}>{copied ? "Link copied" : "Copy link"}</button>
      <a href={image} download="amphora-card.png" className="btn btn-ghost" style={{ minHeight: 46 }}>Download image</a>
    </div>
  );
}
