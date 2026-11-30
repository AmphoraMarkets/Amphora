import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Terms",
  description: "The terms for using Amphora: a non-custodial interface to third-party lending protocols on Elysium and HyperEVM. Read the risks before you borrow.",
  alternates: { canonical: "/terms" }
};

export default function Terms() {
  return (
    <LegalPage
      label="Terms of use"
      title="Terms."
      updated="2026-11-30"
      intro="By using amphora.markets, its app, API, widgets or contracts you agree to these terms. If you do not agree, please do not use them."
      sections={[
        ["What Amphora is", <>
          <p>Amphora is software: a website and open-source smart contracts that help you compare and use lending, borrowing and yield protocols on Elysium and HyperEVM. It is non-custodial. Amphora never holds your funds; loans and deposits sit in the third-party protocols you choose, and every transaction is signed in your own wallet.</p>
          <p>Amphora is not a bank, broker, exchange or adviser, and nothing on the site is financial, investment, legal or tax advice.</p>
        </>],
        ["Your responsibilities", <>
          <ul>
            <li>You keep your wallet, keys and devices safe. Lost keys cannot be recovered by anyone.</li>
            <li>You check every transaction in your wallet before signing it.</li>
            <li>You are allowed to use these services where you live, and you are not on a sanctions list or acting for someone who is.</li>
            <li>You do not use Amphora to break the law, attack the service or its users, or to manipulate markets.</li>
          </ul>
        </>],
        ["Risks you accept", <>
          <ul>
            <li><b>Liquidation.</b> A loan can be liquidated when prices move, and you can lose collateral. Safe-LTV figures are estimates from order-book depth, not promises.</li>
            <li><b>Third-party protocols.</b> Lenders, vaults, oracles, bridges and routers are run by others. They can fail, pause, change their terms or be exploited.</li>
            <li><b>Smart contracts.</b> Amphora&apos;s contracts are tested and statically analysed but have not yet been audited by an outside firm. They may contain bugs. See <Link href="/launch">Launch</Link> and <Link href="/security">Security</Link>.</li>
            <li><b>Automations.</b> Guards, stop orders and refinancing run only within the permissions you grant, but they depend on keepers, networks and prices that can be slow or unavailable. An automation may not act in time.</li>
            <li><b>Data.</b> Rates, prices and health figures can be delayed or wrong. Always confirm in the protocol before acting on them.</li>
            <li><b>Chain risk.</b> Networks can halt, reorganise or charge more for gas than expected. Transactions are final.</li>
          </ul>
        </>],
        ["Fees", <>
          <p>Some actions may carry a fee, shown before you sign. Network gas and the fees of third-party protocols are separate and paid to them.</p>
        </>],
        ["No warranty", <>
          <p>Amphora is provided “as is” and “as available”, without warranties of any kind. To the fullest extent the law allows, the Amphora contributors are not liable for any loss of funds, profits or data, or for indirect or consequential damages, arising from your use of the site, the app, the API or the contracts.</p>
        </>],
        ["Changes", <>
          <p>We may change these terms or the service at any time. The date at the top shows the latest version; continuing to use Amphora after a change means you accept it. Questions: <a href="https://x.com/AmphoraMarkets" target="_blank" rel="noopener">@AmphoraMarkets</a>. See also the <Link href="/privacy">Privacy</Link> page.</p>
        </>]
      ]}
    />
  );
}
