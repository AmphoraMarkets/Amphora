/**
 * Keeper helpers: check many positions in parallel (reads only), but send transactions one at a time so the keeper's
 * nonce never races. Per-run memo for values that are the same for every position (prices, decimals, token addresses).
 */
export async function eachLimit<T>(items: T[], limit: number, fn: (it: T) => Promise<void>) {
  let i = 0;
  const worker = async () => { while (i < items.length) { const it = items[i++]; await fn(it); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <R>(f: () => Promise<R>): Promise<R> => { const run = tail.then(f, f); tail = run.catch(() => {}); return run; };
}

export function memo() {
  const m = new Map<string, Promise<unknown>>();
  return <R>(k: string, f: () => Promise<R>): Promise<R> => {
    if (!m.has(k)) m.set(k, f().catch((e) => { m.delete(k); throw e; }));
    return m.get(k) as Promise<R>;
  };
}
