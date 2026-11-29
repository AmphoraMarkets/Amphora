export function pct(x: number, digits = 1) {
  if (!Number.isFinite(x)) return "—";
  return `${(x * 100).toFixed(digits)}%`;
}
export function usd(x: number, compact = false) {
  if (!Number.isFinite(x)) return "—";
  if (compact) {
    const a = Math.abs(x);
    if (a >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(x / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `$${(x / 1e3).toFixed(1)}K`;
  }
  return x.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: x < 10 ? 4 : 2 });
}
export function num(x: number, d = 2) {
  return Number.isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: d }) : "—";
}
