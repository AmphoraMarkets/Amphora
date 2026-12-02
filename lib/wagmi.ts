import { createConfig, createConnector, http, injected } from "wagmi";
import { walletConnect } from "wagmi/connectors/walletConnect";
import { coinbaseWallet } from "wagmi/connectors/coinbaseWallet";
import { safe } from "wagmi/connectors/safe";
import { elysium, hyperEvm } from "./chains";

const wcProjectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID;
const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://amphora.markets";

/**
 * Browser wallets are found automatically (EIP-6963). WalletConnect adds every mobile wallet by QR or deep link
 * once NEXT_PUBLIC_WC_PROJECT_ID is set (free at cloud.reown.com). Coinbase Wallet covers its app and smart wallet.
 */
/**
 * Coinbase Wallet without the cost at page load: wagmi checks every connector on reconnect, and asking this one
 * loads the Coinbase SDK. Only ask it when Coinbase Wallet was the last wallet used here.
 */
function lazyCoinbase() {
  const base = coinbaseWallet({ appName: "Amphora", appLogoUrl: `${site}/icons/icon-192.png` });
  return createConnector((config) => {
    const c = base(config);
    let armed = false;
    const recent = () => { try { return (localStorage.getItem("wagmi.recentConnectorId") ?? "").includes("coinbaseWalletSDK"); } catch { return false; } };
    return {
      ...c,
      // wagmi's reconnect asks every connector for its provider first; skip loading the SDK unless it is wanted.
      async getProvider(...args: Parameters<typeof c.getProvider>) {
        if (!armed && !recent()) return undefined as unknown as Awaited<ReturnType<typeof c.getProvider>>;
        return c.getProvider(...args);
      },
      connect: (async function (this: typeof c, ...args: Parameters<typeof c.connect>) { armed = true; return c.connect.apply(this, args); }) as typeof c.connect,
      async isAuthorized() { return armed || recent() ? c.isAuthorized.apply(this) : false; }
    };
  });
}

/** Safe{Wallet} UIs Amphora may run inside as a Safe App (multisig: every step becomes one Safe transaction). */
export const SAFE_DOMAINS = [/^app\.safe\.global$/, /\.safe\.global$/, /^safe\.onchainden\.com$/];
export const inIframe = () => { try { return typeof window !== "undefined" && window.self !== window.top; } catch { return true; } };

export const wagmiConfig = createConfig({
  chains: [elysium, hyperEvm],
  connectors: [
    ...(inIframe() ? [safe({ allowedDomains: SAFE_DOMAINS, shimDisconnect: false })] : []),
    injected(),
    ...(wcProjectId ? [walletConnect({ projectId: wcProjectId, showQrModal: true, metadata: { name: "Amphora", description: "Safer borrowing on Hyperliquid", url: site, icons: [`${site}/icons/icon-192.png`] } })] : []),
    lazyCoinbase()
  ],
  transports: { [elysium.id]: http(), [hyperEvm.id]: http() },
  ssr: true
});
