import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Amphora collects, why, where it is kept and how to remove it. No accounts, no cookies for tracking, no selling of data.",
  alternates: { canonical: "/privacy" }
};

export default function Privacy() {
  return (
    <LegalPage
      label="Privacy"
      title="Privacy."
      updated="2026-11-30"
      intro="Amphora has no accounts and asks for no name, email or phone number. Most of the app reads public blockchain data in your browser. This page lists everything we do keep, and why."
      sections={[
        ["What we never collect", <>
          <ul>
            <li>Your private keys or seed phrase. Every transaction is signed in your own wallet; Amphora never sees the key.</li>
            <li>Names, emails, phone numbers or ID documents.</li>
            <li>Advertising or cross-site tracking cookies. We do not sell or rent any data.</li>
          </ul>
        </>],
        ["What is kept, and why", <>
          <ul>
            <li><b>Usage statistics.</b> Vercel Web Analytics and Speed Insights count page views and page speed. They are aggregated and cookieless and do not identify you.</li>
            <li><b>Error reports.</b> When a page crashes, the browser sends the error message, the page path and a device type. Wallet addresses and long numbers are removed from the message before it is stored.</li>
            <li><b>Security reports.</b> Your browser may report blocked scripts (Content Security Policy). These hold the page and the blocked address, nothing about you.</li>
            <li><b>Alerts you turn on.</b> If you enable push alerts, we keep the push address your browser gives us, the rules you set (for example a health-factor level) and the wallet they watch, so we can send the alert.</li>
            <li><b>Webhooks you register.</b> The URL you give, the events you picked and any wallet or filters you set.</li>
            <li><b>Automations you approve.</b> When a keeper acts for a wallet that granted it permission, we log the time, the action and the transaction hash so the app can show it under “Done for you”. The same facts are public on-chain.</li>
            <li><b>Early-user record.</b> When you connect a wallet, its public address is kept so its on-chain positions in the Amphora vault, Amphora&apos;s Morpho markets and auto-protected loans can be counted for early users. Only those public balances are read; nothing else is linked to the address.</li>
            <li><b>API keys.</b> If you get an API key, its label and request counts.</li>
          </ul>
        </>],
        ["Kept in your browser only", <>
          <p>Your theme, dismissed tips, onboarding progress, watched addresses and similar settings are saved in your browser&apos;s local storage. They never leave your device; clearing site data removes them.</p>
        </>],
        ["Services we rely on", <>
          <p>Pages are hosted on Vercel, which also stores the items above (Vercel Blob). To show live numbers the app talks to public services directly: HyperEVM and Elysium RPC nodes, the Hyperliquid API, the lenders and vaults it compares (such as HyperLend, HypurrFi, Felix, Morpho, Euler, Pendle, Kinetiq) and swap routers. Wallet connections may use WalletConnect, Coinbase Wallet or Safe. Each of these sees your IP address and the request, under its own privacy policy.</p>
          <p>Anything you do on-chain is public by nature and cannot be deleted by anyone.</p>
        </>],
        ["How long, and removing it", <>
          <ul>
            <li>Turning off alerts in the app deletes the push address and its rules. Deleting a webhook or revoking an API key removes it.</li>
            <li>Error reports are grouped by day and by message; they hold no wallet or personal details.</li>
            <li>Keeper logs keep the latest 200 actions per wallet. To have a wallet&apos;s log removed, ask us (below) from that wallet&apos;s owner.</li>
          </ul>
        </>],
        ["Contact", <>
          <p>Questions or removal requests: message <a href="https://x.com/AmphoraMarkets" target="_blank" rel="noopener">@AmphoraMarkets</a> on X or open an issue on <a href="https://github.com/AmphoraMarkets/Amphora/issues" target="_blank" rel="noopener">GitHub</a>. See also the <Link href="/terms">Terms</Link>.</p>
        </>]
      ]}
    />
  );
}
