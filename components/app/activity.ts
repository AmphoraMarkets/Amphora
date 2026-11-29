/** Transactions signed through Amphora, kept in this browser so the History page can list them. */
export type Activity = { hash: string; chainId: number; label: string; time: number };
const key = (a: string) => `amphora-activity-${a.toLowerCase()}`;

export function logActivity(address: string | undefined, a: Activity) {
  if (!address) return;
  try {
    const list = readActivity(address).filter((x) => x.hash !== a.hash);
    list.unshift(a);
    localStorage.setItem(key(address), JSON.stringify(list.slice(0, 200)));
  } catch {}
}

export function readActivity(address: string): Activity[] {
  try { return JSON.parse(localStorage.getItem(key(address)) ?? "[]") as Activity[]; } catch { return []; }
}
