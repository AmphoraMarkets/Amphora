"use client";
import { useEffect, useState } from "react";
import { Icon } from "../Icon";

const KEY = "amphora-theme";

/** Light by default; dark is a choice remembered in this browser. Applies to the app only. */
export default function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    let d = false;
    try { d = localStorage.getItem(KEY) === "dark"; } catch {}
    setDark(d);
    document.documentElement.dataset.theme = d ? "dark" : "light";
    return () => { delete document.documentElement.dataset.theme; };
  }, []);
  const flip = () => {
    const d = !dark;
    setDark(d);
    document.documentElement.dataset.theme = d ? "dark" : "light";
    try { localStorage.setItem(KEY, d ? "dark" : "light"); } catch {}
  };
  return (
    <button onClick={flip} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}
      style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 999, border: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--surface-2)", color: "var(--ink)" }}>
      <Icon name={dark ? "sun" : "moon"} size={18} />
    </button>
  );
}
