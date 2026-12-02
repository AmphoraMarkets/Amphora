/**
 * Amphora mark ("Strata"): a solid amphora whose lower body is cut by three lines, the order-book depth bands that
 * set every limit. One colour, so it holds up from a 16 px favicon to a billboard.
 *
 * `level` keeps its old meaning for the few places that show a fill (dashboard hedge state, 404, error pages):
 * the y of the liquid surface on the old 120×146 drawing, 38 = full, 121 = empty. Without it the mark is solid.
 */
const BODY = "M27 9h10v7c7 2 13 9 13 18 0 10-8 19-18 25-10-6-18-15-18-25 0-9 6-16 13-18z";
const CUTS = [35, 42, 49];

export function Mark({ size = 28, id = "m", level, title, color = "var(--aqua, #22B39A)" }: { size?: number; id?: string; level?: number; title?: string; color?: string }) {
  const h = Math.round((size * 146) / 120);
  const w = Math.round((h * 40) / 58);
  const fill = level == null ? 1 : Math.max(0, Math.min(1, (121 - level) / 83));
  const surface = 59 - fill * 43; // body spans y 16..59 in this drawing
  return (
    <svg viewBox="12 3 40 58" width={w} height={h} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <mask id={`${id}-cut`}>
          <rect x="0" y="0" width="64" height="64" fill="#fff" />
          {CUTS.map((y) => <rect key={y} x="0" y={y} width="64" height="2.6" fill="#000" />)}
        </mask>
        {level != null && <clipPath id={`${id}-lvl`}><rect x="0" y={surface} width="64" height="64" /></clipPath>}
      </defs>
      <path d="M27 13c-6 0-8 4-7 9M37 13c6 0 8 4 7 9" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />
      <g mask={`url(#${id}-cut)`}>
        <rect x="25" y="5" width="14" height="4" rx="2" fill={color} />
        {level == null ? <path d={BODY} fill={color} /> : (
          <>
            <path d={BODY} fill={color} opacity="0.22" />
            <path d={BODY} fill={color} clipPath={`url(#${id}-lvl)`} />
          </>
        )}
      </g>
    </svg>
  );
}

/** The wordmark: lowercase, Mona Sans at its widest. */
export function Wordmark({ size = 24 }: { size?: number }) {
  return <span className="brand" style={{ fontSize: size, color: "var(--ink)" }}>amphora</span>;
}

/** Raw SVG of the mark for favicons, OG images and other non-React uses. With `bg`, a square app-icon tile. */
export function markSvg(color = "#22B39A", bg?: string, scale = 0.74) {
  const mark = `<defs><mask id="c"><rect x="-50" y="-50" width="200" height="200" fill="#fff"/>${CUTS.map((y) => `<rect x="-50" y="${y}" width="200" height="2.6" fill="#000"/>`).join("")}</mask></defs><path d="M27 13c-6 0-8 4-7 9M37 13c6 0 8 4 7 9" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"/><g mask="url(#c)" fill="${color}"><rect x="25" y="5" width="14" height="4" rx="2"/><path d="${BODY}"/></g>`;
  if (!bg) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="12 3 40 58">${mark}</svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${bg}"/><g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${mark}</g></svg>`;
}
