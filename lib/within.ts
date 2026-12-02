/**
 * Resolve with `fallback` if `p` has not settled within `ms` (or rejects). Keeps one slow upstream from stalling a page:
 * a static build gives each page 180 s, and a hung RPC or API call there fails the whole deploy.
 */
export function within<T, F>(p: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
}
