/**
 * Amphora's own icon set. Every icon is an outline with one "filled" part in the brand teal, the way the mark is a
 * vessel holding liquid: the fill always marks what the icon is about (the level, the safe part, the result).
 * 24×24 grid, 1.7 stroke, round joins. Strokes follow the text colour; the fill uses --aqua.
 */
type Def = { line: string; fill?: string };
const I: Record<string, Def> = {
  dashboard: { line: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z", fill: "M13 14h7v6h-7z" },
  borrow: { line: "M12 3v10M8 9l4 4 4-4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3", fill: "M5.5 17h13v1.2a.8.8 0 0 1-.8.8H6.3a.8.8 0 0 1-.8-.8z" },
  earn: { line: "M3 20h18M4 16l5-5 4 3 7-8M15 6h5v5", fill: "M4 16l5-5 4 3 7-8v14H4z" },
  protect: { line: "M12 3l8 3v6c0 4.6-3.4 8-8 9-4.6-1-8-4.4-8-9V6z", fill: "M4.6 13h14.8c-.9 3.7-3.8 6.3-7.4 7.2-3.6-.9-6.5-3.5-7.4-7.2z" },
  automations: { line: "M12 3l8 3v6c0 4.6-3.4 8-8 9-4.6-1-8-4.4-8-9V6zM13 7l-3 5h4l-3 5", fill: "M13 7l-3 5h4l-3 5z" },
  safe: { line: "M4 5h16v13H4zM7 18v2M17 18v2M12 8.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z", fill: "M12 10a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" },
  markets: { line: "M4 20h16M5 9h3v8H5zM10.5 5h3v12h-3zM16 11h3v6h-3z", fill: "M5 13h3v4H5zM10.5 10h3v7h-3zM16 14h3v3h-3z" },
  radar: { line: "M12 21a9 9 0 1 1 9-9M12 17a5 5 0 1 1 5-5M12 12l6-6", fill: "M12 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z" },
  compare: { line: "M4 5h6v15H4zM14 5h6v15h-6z", fill: "M14 12h6v8h-6z" },
  grades: { line: "M12 3l2.5 2 3.2-.2.8 3.1 2.6 1.9-1.3 2.9 1.3 2.9-2.6 1.9-.8 3.1-3.2-.2L12 21l-2.5-2-3.2.2-.8-3.1-2.6-1.9L4.2 12l-1.3-2.9 2.6-1.9.8-3.1 3.2.2z", fill: "M8.5 12l2.3 2.3 4.7-4.6" },
  data: { line: "M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3zM5 12c0 1.7 3.1 3 7 3s7-1.3 7-3M5 6c0 1.7 3.1 3 7 3s7-1.3 7-3", fill: "M5 13.6c1.3 1 4 1.6 7 1.6s5.7-.6 7-1.6V18c0 1.7-3.1 3-7 3s-7-1.3-7-3z" },
  docs: { line: "M6 3h9l4 4v14H6zM15 3v4h4M9 11h7M9 14h7M9 17h4", fill: "M15 3l4 4h-4z" },
  api: { line: "M8 4c-2 0-3 1-3 3v2c0 1-1 3-2 3 1 0 2 2 2 3v2c0 2 1 3 3 3M16 4c2 0 3 1 3 3v2c0 1 1 3 2 3-1 0-2 2-2 3v2c0 2-1 3-3 3", fill: "M12 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z" },
  sdk: { line: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9", fill: "M12 12l8-4.5v9L12 21z" },
  webhooks: { line: "M9 7a3 3 0 1 1 5 2.2L11 15M6.5 18a3 3 0 1 1 1.8-5.4M17.5 18a3 3 0 0 0 0-6H12", fill: "M17.5 15.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4z" },
  mcp: { line: "M7 7h10v10H7zM10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3", fill: "M9.5 12.5h5V15h-5z" },
  security: { line: "M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3", fill: "M6 16h12v5H6z" },
  help: { line: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM9.6 9.4a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1.1.9-1.1 1.8", fill: "M12 15.6a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z" },
  swap: { line: "M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4", fill: "M3 8l4-4 4 4z" },
  history: { line: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2", fill: "M12 12V3a9 9 0 0 1 9 9z" },
  elysium: { line: "M3 17h18M5 17v-5M19 17v-5M3 12c4 0 6-5 9-5s5 5 9 5M9 17V9.5M15 17V9.5", fill: "M3 18.5h18v2H3z" },
  watch: { line: "M2 12c3-6 7-7 10-7s7 1 10 7c-3 6-7 7-10 7s-7-1-10-7z", fill: "M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z" },
  permissions: { line: "M14.5 3a6.5 6.5 0 1 1-2 12.7L10 18H8v2H5v-3l5.3-5.3A6.5 6.5 0 0 1 14.5 3z", fill: "M15.5 6.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z" },
  curator: { line: "M12 4l9 5-9 5-9-5zM3 14l9 5 9-5", fill: "M12 4l9 5-9 5-9-5z" },
  receive: { line: "M4 13l2.5-8h11l2.5 8v6H4zM4 13h5l1 2h4l1-2h5", fill: "M4.6 14h3.8l1 2h5.2l1-2h3.8v4.4H4.6z" },
  status: { line: "M3 12h4l2-5 4 10 2-5h6", fill: "M19.5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" },
  spark: { line: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z", fill: "M12 7.5l1 3.5 3.5 1-3.5 1-1 3.5-1-3.5-3.5-1 3.5-1z" },
  launch: { line: "M5 19c0-3 1-5 3-6l6-6c2-2 5-3 7-3 0 2-1 5-3 7l-6 6c-1 2-3 3-6 3zM9 15l-2-2", fill: "M14 7a2 2 0 1 1 3 3 2 2 0 0 1-3-3z" }
};

export const BRAND_ICONS = Object.keys(I);

export function BrandIcon({ name, size = 20, accent = "var(--aqua)" }: { name: string; size?: number; accent?: string }) {
  const d = I[name] ?? I.spark;
  const strokeFill = name === "grades"; // the tick is drawn, not filled
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true">
      {d.fill && (strokeFill
        ? <path d={d.fill} stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        : <path d={d.fill} fill={accent} opacity="0.9" />)}
      <path d={d.line} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
