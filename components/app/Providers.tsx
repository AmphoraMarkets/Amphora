"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider, useAccount, useConnect } from "wagmi";
import { useEffect, useState } from "react";
import { inIframe, wagmiConfig } from "@/lib/wagmi";

/** Inside a Safe{Wallet} UI, connect the Safe itself right away: no wallet picker, every step is a Safe transaction. */
function SafeAutoConnect() {
  const { connectors, connect } = useConnect();
  const { isConnected, connector } = useAccount();
  useEffect(() => {
    if (!inIframe() || (isConnected && connector?.id === "safe")) return;
    const c = connectors.find((x) => x.id === "safe");
    if (c) connect({ connector: c });
  }, [connectors, connect, isConnected, connector]);
  return null;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }));
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={qc}><SafeAutoConnect />{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
