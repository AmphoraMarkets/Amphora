import { swapQuote } from "../lib/swap";
const r = await swapQuote("0xb88339CB7199b77E23DB6E890353E22632Ba630f", "0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70", 20_000_000_000n);
console.log(r.routeSummary.amountOut, JSON.stringify(r.routeSummary.route.map((h: any[]) => h.map((x: any) => x.exchange))));
const r2 = await swapQuote("0xb88339CB7199b77E23DB6E890353E22632Ba630f", "0x02c6a2fA58cC01A18B8D9E00eA48d65E4dF26c70", 3_000_000_000n);
console.log(r2.routeSummary.amountOut, JSON.stringify(r2.routeSummary.route.map((h: any[]) => h.map((x: any) => x.exchange))));
