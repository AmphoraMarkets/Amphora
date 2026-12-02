"use client";
import { useEffect, useState } from "react";
import { Icon } from "../Icon";

const KEY = "amphora-theme";

/** Dark by default; a visitor who picks light here keeps it in this browser, site-wide. */
export default function ThemeToggle() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    let d = true;
    try { d = localStorage.getItem(KEY) !== "light"; } catch {}
    setDark(d);
    document.documentElement.dataset.theme = d ? "dark" : "light";
  }, []);
  const flip = () => {
    const d = !dark;
    setDark(d);
    document.documentElement.dataset.theme = d ? "dark" : "light";
    try { localStorage.setItem(KEY, d ? "dark" : "light"); } catch {}
  };
  return (
    <button onClick={flip} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}
      className="icon-btn">
      <Icon name={dark ? "sun" : "moon"} size={18} />
    </button>
  );
}
