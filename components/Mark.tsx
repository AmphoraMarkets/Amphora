/** Amphora glass-vessel mark (2D). Used for nav, favicons and the WebGL fallback. */
const BODY = "M52 38 C36 42 26 56 26 74 C26 96 40 112 60 121 C80 112 94 96 94 74 C94 56 84 42 68 38 Z";

export function Mark({ size = 28, id = "m", level = 66, title }: { size?: number; id?: string; level?: number; title?: string }) {
  const lines = [82, 94, 104, 113];
  return (
    <svg viewBox="0 0 120 146" width={size} height={Math.round((size * 146) / 120)} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={`${id}gl`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0.95" />
          <stop offset="0.5" stopColor="#E4F3F1" stopOpacity="0.55" />
          <stop offset="1" stopColor="#CFE3E6" stopOpacity="0.8" />
        </linearGradient>
        <linearGradient id={`${id}lq`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6AE6CF" />
          <stop offset="0.5" stopColor="#22B39A" />
          <stop offset="1" stopColor="#0F6E5E" />
        </linearGradient>
        <linearGradient id={`${id}st`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2A3B63" />
          <stop offset="1" stopColor="#0B1428" />
        </linearGradient>
        <clipPath id={`${id}c`}><path d={BODY} /></clipPath>
      </defs>
      <path d="M51 22 C37 21 32 34 38 47" fill="none" stroke={`url(#${id}st)`} strokeWidth="5" strokeLinecap="round" />
      <path d="M69 22 C83 21 88 34 82 47" fill="none" stroke={`url(#${id}st)`} strokeWidth="5" strokeLinecap="round" />
      <path d="M52 16 L68 16 L67 39 L53 39 Z" fill={`url(#${id}gl)`} stroke={`url(#${id}st)`} strokeWidth="3" strokeLinejoin="round" />
      <path d={BODY} fill={`url(#${id}gl)`} />
      <g clipPath={`url(#${id}c)`}>
        <rect x="20" y={level} width="80" height="70" fill={`url(#${id}lq)`} />
        <ellipse cx="60" cy={level} rx="34" ry="4.5" fill="#9AF2E1" />
        {lines.map((y) => (
          <path key={y} d={`M20 ${y} C40 ${y + 2} 80 ${y + 2} 100 ${y}`} fill="none" stroke="#fff" strokeOpacity="0.38" strokeWidth="1.2" />
        ))}
      </g>
      <path d={BODY} fill="none" stroke={`url(#${id}st)`} strokeWidth="3.2" strokeLinejoin="round" />
      <path d="M36 58 C31 70 32 86 40 99" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="4" strokeLinecap="round" />
      <rect x="41" y="8" width="38" height="9" rx="4.5" fill={`url(#${id}st)`} />
      <path d="M54 120 L66 120 L64 130 L56 130 Z" fill={`url(#${id}st)`} />
      <rect x="50" y="129" width="20" height="5" rx="2.5" fill={`url(#${id}st)`} />
    </svg>
  );
}

export function Wordmark({ size = 24 }: { size?: number }) {
  return (
    <span className="brand" style={{ fontSize: size, color: "var(--ink)" }}>
      amphora<span style={{ color: "var(--aqua)" }}>.</span>
    </span>
  );
}
