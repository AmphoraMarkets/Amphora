import { createConfig, http, injected } from "wagmi";
import { walletConnect } from "wagmi/connectors/walletConnect";
import { coinbaseWallet } from "wagmi/connectors/coinbaseWallet";
import { elysium, hyperEvm } from "./chains";

const wcProjectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID;
const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://amphora.markets";

/**
 * Browser wallets are found automatically (EIP-6963). WalletConnect adds every mobile wallet by QR or deep link
 * once NEXT_PUBLIC_WC_PROJECT_ID is set (free at cloud.reown.com). Coinbase Wallet covers its app and smart wallet.
 */
export const wagmiConfig = createConfig({
  chains: [elysium, hyperEvm],
  connectors: [
    injected(),
    ...(wcProjectId ? [walletConnect({ projectId: wcProjectId, showQrModal: true, metadata: { name: "Amphora", description: "Credit that knows the market", url: site, icons: [`${site}/icons/icon-192.png`] } })] : []),
    coinbaseWallet({ appName: "Amphora", appLogoUrl: `${site}/icons/icon-192.png` })
  ],
  transports: { [elysium.id]: http(), [hyperEvm.id]: http() },
  ssr: true
});
