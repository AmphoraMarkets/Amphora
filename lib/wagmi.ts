import { createConfig, http, injected } from "wagmi";
import { elysium, hyperEvm } from "./chains";

export const wagmiConfig = createConfig({
  chains: [elysium, hyperEvm],
  connectors: [injected()],
  transports: { [elysium.id]: http(), [hyperEvm.id]: http() },
  ssr: true
});
