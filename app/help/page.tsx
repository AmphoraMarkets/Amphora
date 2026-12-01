import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/Icon";

export const metadata: Metadata = {
  title: "Help center",
  description: "Guides for borrowing, refinancing, repaying with collateral, leverage, Earn and alerts on Amphora; a glossary; and what to do when a transaction fails.",
  alternates: { canonical: "/help" }
};

type Item = { id: string; q: string; a: React.ReactNode };

const GUIDES: Item[] = [
  { id: "first-loan", q: "Take your first loan", a: <>Open <b>Borrow</b>, pick what you lock (HYPE, kHYPE, BTC or ETH) and the stablecoin you want. Amphora lists every lender with its rate and the <a href="#safe-ltv">safe LTV</a> for that collateral, and puts the cheapest open market first. Choose an amount; the sheet shows each step (approve, supply, borrow) with a dry-run preview of what will move before your wallet opens. Keep health above 1.5 at the start so normal price swings do not reach liquidation.</> },
  { id: "refinance", q: "Move a loan to a cheaper lender", a: <>When another lender is cheaper for the same loan, the dashboard shows a <b>Refinance</b> card with the yearly saving. It repays the old loan, moves the collateral and borrows again on the new lender, step by step from your wallet. Morpho loans can move in one transaction (&quot;in one go&quot;) once that helper is live.</> },
  { id: "repay-collateral", q: "Repay with collateral (no stablecoins needed)", a: <>On a loan, tap <b>Repay with collateral</b>. Amphora withdraws a slice of collateral, swaps it on KyberSwap and repays, in rounds that never take health below 1.1 in between. Big repayments can take several rounds of signatures; each round shows its own preview.</> },
  { id: "collateral-swap", q: "Swap the collateral under a loan", a: <>Use <b>Swap collateral</b> on a loan to move from, say, HYPE to kHYPE without closing it. The loan stays open; Amphora moves the collateral in slices that keep health safe. The new asset can have a different max LTV, which the sheet shows before you sign.</> },
  { id: "leverage", q: "Leverage and closing a leveraged loan", a: <>Leverage borrows stablecoins, buys more collateral and adds it, so your exposure grows. Check the <b>Stress test</b> in the borrow sheet first: it shows the liquidation price and what a sharp drop would do. The <b>Strategy calculator</b> on Earn shows what a looped position earns or costs at current rates. To unwind, repay with collateral or close the position.</> },
  { id: "earn", q: "Earn on stablecoins and HYPE", a: <>Open <b>Earn</b> to compare supply rates across lenders and Morpho vaults. A vault marked <b>Full</b> has reached its curator&apos;s caps and cannot take deposits; when only a little room is left, Amphora shows how much and blocks a larger deposit. <b>Fixed yield</b> uses Pendle PT, which you can hold to maturity for a known rate.</> },
  { id: "alerts", q: "Get alerts on your phone", a: <>On the <b>Dashboard</b>, connect your wallet and use the <b>Alerts on this phone</b> card to turn on liquidation alerts and pick a health level (1.5, 1.3 or 1.15), and optionally an alert when a loan&apos;s 30-day chance of liquidation rises above 2, 5 or 10%. Amphora checks every 5 minutes and sends a push with a link straight to the fix. You can also add rate alerts, price alerts and a Monday summary. On iPhone, add Amphora to the Home Screen first (Share → Add to Home Screen), then turn alerts on from there.</> },
  { id: "odds", q: "What does “chance of liquidation” mean?", a: <>Borrow and the Dashboard stress test show how likely the collateral is to touch your liquidation price within 7 or 30 days, based on how much it moved over the last 60 days. Big crashes are sharper than that history, so treat it as the least it could be. Lower the LTV or add collateral to bring it down; under 5% in 30 days is a sensible starting point. You can also get a push when it rises above 2, 5 or 10% (<a href="#alerts">alerts</a>).</> },
  { id: "health-history", q: "See how close my loans came to liquidation", a: <>The Dashboard&apos;s <b>Health over time</b> chart shows each loan&apos;s health over the last 7 or 30 days, with the 1.0 liquidation line and a 1.2 caution line, and the lowest point each loan reached. A point is saved each hour your loans are checked here or by your alerts.</> },
  { id: "compare", q: "Which lender is cheaper or safer?", a: <>Open <Link href="/compare">Compare lenders</Link> for every HyperEVM lender side by side, or a pair such as <Link href="/compare/hyperlend-vs-hypurrfi">HyperLend vs HypurrFi</Link>: live rates against HYPE, BTC and ETH, max LTV, liquidity, safety grade and bad debt.</> },
  { id: "share-plan", q: "Share a loan plan", a: <>On Borrow, set the collateral, amount and LTV, then tap <b>Share this plan</b>. You get a card to post on X, copy as a link or download; anyone opening the link can tap <b>Open this plan</b> to load the same numbers.</> },
  { id: "search", q: "Find anything fast", a: <>In the app press <b>⌘K</b>, <b>Ctrl+K</b> or <b>/</b>, or tap the search icon, then type a page (Borrow, Permissions), an action (revoke, repay) or a coin (HYPE) and press Enter.</> },
  { id: "tour", q: "Take the tour", a: <>A 5-step tour of the app: <Link prefetch={false} href="/app?tour=1">start it on the Dashboard</Link>. Full documentation lives in <Link href="/docs">Docs</Link>.</> },
  { id: "automations", q: "See every automation I switched on", a: <>Open <Link prefetch={false} href="/app/automations">Your automations</Link>: guards, stops, auto-refinance, auto-yield, auto-repay and rate orders with the limits you set, read from the chain, each with a Turn off button.</> },
  { id: "permissions", q: "See and revoke what Amphora can do", a: <>Open <Link prefetch={false} href="/app/permissions">Permissions</Link>: every Morpho authorization, token approval, credit delegation and Felix manager role your wallet gave, read from the chain, with a Revoke button for each.</> },
  { id: "loan-tools", q: "Protect, move, automate or close a loan", a: <>Every loan card on the Dashboard has one menu, <b>Protect, move, automate or close</b>. <b>Protect</b>: auto-protect, stop-loss / take-profit, soft liquidation. <b>Move</b>: swap collateral, swap the debt token, move to Morpho or into Felix, or hand the loan to another wallet. <b>Automate</b>: auto-refinance. <b>Close</b>: repay with collateral or close in one go. Tools whose contracts are not live yet do not show. Details: <Link href="/docs/loan-tools">Loan tools</Link>.</> },
  { id: "hedge", q: "Hedge your loans against a HYPE drop", a: <>On the Dashboard, <b>Hedge your loans&apos; HYPE</b> shorts HYPE on Hyperliquid sized to the HYPE (and HYPE-staking) collateral across your loans. A drop then hurts the loan but pays on the short. You need USDC as margin on Hyperliquid; the short has its own liquidation price and pays or earns funding.</> },
  { id: "split", q: "Borrow a large amount at the lowest rate", a: <>For sizes from about $20K the Borrow page may show <b>Split across N lenders</b>: one loan per lender at the same LTV, sized so the blended rate is lowest. Each leg is its own loan with its own health. <b>Backtest this loan</b> shows what the last 90 days would have done to it on each lender.</> },
  { id: "rate-order", q: "Borrow when the rate drops", a: <>Too expensive today? <b>Rate too high? Borrow automatically when it drops</b> places an order the keeper fills once the lender&apos;s rate is at or under your target. Keep the collateral in your wallet until it fills; cancel any time.</> },
  { id: "automation", q: "Automations and the permissions they need", a: <>Auto-refinance, auto-yield, auto-repay, guards and rate orders run on Amphora&apos;s keeper inside rules you set on-chain. They need permissions such as Morpho authorization, an aToken approval or credit delegation; turning a feature off removes what it can. Full list: <Link href="/docs/automation">Automation</Link>. See what the keepers are doing on <Link href="/status">Status</Link>.</> },
  { id: "emergency", q: "Close everything fast", a: <><b>Emergency: close all my loans</b> on the Dashboard repays every loan with its own collateral and sends the rest back, with a preview first. It sells at today&apos;s market price, which in a crash may be low; Felix troves need feUSD in your wallet.</> },
  { id: "safe", q: "Use Amphora from a Safe or move a loan to one", a: <>Add <b>{"/app"}</b> as a custom Safe App and every multi-step action becomes one Safe transaction (<Link href="/safe">how</Link>). To move an existing loan into a Safe, open the loan&apos;s menu → <b>Move to another wallet</b>, then open the link it gives you from the Safe to accept.</> },
  { id: "elysium", q: "Elysium, gas and moving funds to Hyperliquid", a: <>The <b>Elysium</b> tab bridges between HyperEVM and Elysium and tracks withdrawals until they land. On the Dashboard, if you have no HYPE for gas, <b>Gas top-up</b> swaps a small amount of a stablecoin into HYPE. <b>To Hyperliquid</b> sends USDC or HYPE from HyperEVM to your HyperCore account for trading.</> }
];

const GLOSSARY: [string, string, React.ReactNode][] = [
  ["health", "Health factor", "Collateral value × liquidation threshold ÷ debt. Above 1 the loan is safe; at 1 or below a liquidator can repay part of it and take collateral plus a bonus. Prices move, so leave room."],
  ["ltv", "LTV (loan-to-value)", "Debt ÷ collateral value. Each lender has a max LTV for new borrowing and a higher liquidation threshold (LLTV on Morpho)."],
  ["safe-ltv", "Safe LTV", <>Amphora&apos;s own limit, set from how much of the asset the Hyperliquid order book can absorb within 2% of the price. Thin books get lower limits. The method is in the <Link href="/docs/risk-engine">docs</Link>.</>],
  ["liquidation", "Liquidation", "When health drops to 1, a third party repays part of your debt and takes the same value of collateral plus a penalty (often 5–10%). You keep the rest of the position."],
  ["apy", "APY", "Yearly rate including compounding. Borrow APY is what the loan costs; supply APY is what deposits earn. Both change every block with utilization."],
  ["net-interest", "Net interest", "What you earn on deposits minus what your loans cost, per month at current rates. Shown on the dashboard with a history of net worth."],
  ["vault", "Vault, curator and caps", "A Morpho vault spreads deposits over several lending markets chosen by a curator. Caps limit how much each market can take; when all are reached, the vault is full."],
  ["soft-liquidation", "Soft liquidation", "Optional on Morpho loans. Once your LTV passes a level a little below the liquidation line, liquidators may repay a small slice of the debt for a small bonus, instead of a full liquidation with the full penalty later. It depends on liquidators supporting it, so keep alerts on."],
  ["isolated", "Isolated market", "A Morpho Blue market with one collateral and one loan token. Risk stays inside that pair."],
  ["flash", "Flash loan", "A loan that is borrowed and repaid in the same transaction. Amphora's one-transaction tools use Morpho's free flash loan; if repayment fails, the whole transaction is undone."],
  ["slippage", "Slippage limit", "The worst price you accept on a swap. Amphora uses 0.5% by default; if the price moves more before your transaction lands, it reverts instead of filling badly."],
  ["preview", "Preview (simulation)", "Before your wallet opens, Amphora dry-runs each step on HyperEVM and shows the balance changes. If the dry run fails, nothing is sent."],
  ["batch", "Batched transactions", "If your wallet supports EIP-5792 batches (smart-account wallets, and EIP-7702 accounts such as MetaMask Smart Account where available), steps like approve + supply are simulated together and signed in one prompt, and they land together or not at all. Other wallets sign each step in turn."],
  ["authorization", "Authorization", "Some one-transaction tools need you to allow Amphora's helper contract to act on your Morpho position for that transaction. The last step removes the permission again."]
];

const ERRORS: Item[] = [
  { id: "err-simulation", q: "“Simulation says this step would fail”", a: "The dry run reverted, so nothing was sent and no gas was spent. Usually the amount is too large for your balance, the lender's cap, or your health. Lower the amount, refresh the page so balances update, and try again." },
  { id: "err-gas", q: "Insufficient funds for gas", a: <>Every HyperEVM transaction needs a little HYPE. Use <b>Gas top-up</b> on the dashboard to swap a few dollars of stablecoin into HYPE, or bridge some in, then retry.</> },
  { id: "err-slippage", q: "Swap returned too little / slippage", a: "The price moved more than the slippage limit between the quote and the transaction. Nothing changed. Try again for a fresh quote, or split a large swap into smaller ones; thin markets move more." },
  { id: "err-health", q: "Health factor too low / insufficient collateral", a: "The lender refused because this step would leave the loan unsafe. Borrow or withdraw less, or add collateral first. For repay-with-collateral, use smaller rounds." },
  { id: "err-cap", q: "Supply or borrow cap reached / vault full", a: "The lender or vault has hit a limit set by its risk managers. Pick another lender or vault from the list (Amphora shows what is still open), or try a smaller amount later." },
  { id: "err-balance", q: "Transfer amount exceeds balance or allowance", a: "Your wallet holds less than the step needs, often because an earlier step filled slightly differently or interest moved the debt. Refresh and retry; the approve step will run again if needed." },
  { id: "err-nonce", q: "Nonce too low / replacement underpriced", a: "Your wallet has a pending or stuck transaction. Wait for it to confirm, or speed it up or cancel it in your wallet, then start again." },
  { id: "err-auth", q: "Unauthorized", a: "A one-transaction tool ran without the Morpho permission it needs. Start the flow again from the beginning so the authorization step runs first." },
  { id: "err-network", q: "Wrong network", a: "Switch your wallet to HyperEVM (chain 999) or to Elysium for the Elysium tab. Amphora asks your wallet to switch; some wallets need you to approve it." },
  { id: "err-rpc", q: "Timeout, rate limit or request failed", a: <>A public RPC or partner API was slow. Wait a moment and retry. The <Link href="/status">status page</Link> shows whether a dependency is down right now.</> },
  { id: "err-reverted", q: "Transaction reverted", a: "It was mined but undone, so only gas was spent and your positions are as they were. Check the steps list: later steps did not run. Refresh, review the amounts, and try again. If it repeats, write to us with the transaction hash." },
  { id: "failed", q: "Something else went wrong", a: <>Copy the error and the transaction hash (if any) and open an issue on <a href="https://github.com/AmphoraMarkets/Amphora/issues">GitHub</a>. Amphora never holds your funds: whatever happened, your positions are on the lenders themselves and visible on the dashboard.</> }
];

const H = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <h2 id={id} className="serif" style={{ scrollMarginTop: 100, margin: "48px 0 14px", fontSize: "clamp(30px, 4vw, 40px)", lineHeight: 1.05 }}>{children}</h2>
);
const Faq = ({ items }: { items: Item[] }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
    {items.map((i) => (
      <details key={i.id} id={i.id} className="card help-item" style={{ padding: "14px 18px", scrollMarginTop: 100 }}>
        <summary style={{ cursor: "pointer", fontSize: 16, fontWeight: 600, listStyle: "none", display: "flex", justifyContent: "space-between", gap: 12 }}>{i.q}<span aria-hidden style={{ color: "var(--muted)" }}>+</span></summary>
        <div style={{ marginTop: 10, fontSize: 15, lineHeight: 1.7, color: "var(--ink-2)" }}>{i.a}</div>
      </details>
    ))}
  </div>
);

export default function Help() {
  return (
    <div style={{ position: "relative", minHeight: "100vh", overflowX: "clip" }}>
      {/* Opens the entry a link points to (e.g. /help#err-gas from an error in the app). */}
      <script dangerouslySetInnerHTML={{ __html: `(function(){function o(){var h=location.hash.slice(1);if(!h)return;var e=document.getElementById(h);if(e&&e.tagName==="DETAILS"){e.open=true;e.scrollIntoView({block:"start"});}}addEventListener("hashchange",o);if(document.readyState!=="loading")o();else addEventListener("DOMContentLoaded",o);})();` }} />
      <main><article style={{ maxWidth: 760, margin: "0 auto", padding: "40px 20px 100px" }}>
        <div className="label">Help center</div>
        <h1 className="serif" style={{ margin: "6px 0 14px", fontSize: "clamp(44px, 7vw, 76px)", lineHeight: 0.98 }}>How to use Amphora.</h1>
        <p style={{ margin: 0, fontSize: 16, lineHeight: 1.7, color: "var(--ink-2)" }}>Short guides, the words you will see in the app, and what to do when a transaction fails. Everything runs from your own wallet; Amphora never holds funds.</p>
        <nav aria-label="Sections" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 18 }}>
          {[["guides", "Guides"], ["glossary", "Glossary"], ["errors", "Failed transactions"]].map(([id, l]) => <a key={id} href={`#${id}`} className="pill pill-mod" style={{ textDecoration: "none", fontSize: 14, padding: "8px 14px" }}>{l}</a>)}
        </nav>

        <H id="guides">Guides</H>
        <Faq items={GUIDES} />

        <H id="glossary">Glossary</H>
        <dl className="card" style={{ margin: 0, padding: "6px 18px" }}>
          {GLOSSARY.map(([id, term, def], i) => (
            <div key={id} id={id} style={{ padding: "12px 0", borderTop: i ? "1px solid var(--line)" : "none", scrollMarginTop: 100 }}>
              <dt style={{ fontWeight: 700, fontSize: 15 }}>{term}</dt>
              <dd style={{ margin: "4px 0 0", fontSize: 15, lineHeight: 1.65, color: "var(--ink-2)" }}>{def}</dd>
            </div>
          ))}
        </dl>

        <H id="errors">When a transaction fails</H>
        <p style={{ margin: "0 0 14px", fontSize: 15, lineHeight: 1.7, color: "var(--ink-2)" }}>Errors in the app link here. A failed step never leaves funds half-way inside Amphora: either the wallet did not send it, or the chain undid it.</p>
        <Faq items={ERRORS} />

        <p style={{ margin: "40px 0 0", fontSize: 14, color: "var(--muted)" }}><Link href="/docs">Docs</Link> · <Link href="/changelog">What&apos;s new</Link> · <Link href="/status">Status</Link> · <Link href="/security">Security</Link> · <a href="https://github.com/AmphoraMarkets/Amphora/issues">Report a problem</a></p>
      </article></main>
    </div>
  );
}
