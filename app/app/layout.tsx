import type { Metadata } from "next";
import Providers from "@/components/app/Providers";
import Shell from "@/components/app/Shell";

export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s · Amphora" },
  description: "Your balances on Elysium and HyperEVM, Hyperliquid positions, lender health and liquidation watch in one place.",
  alternates: { canonical: "/app" }
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
    <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('amphora-theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}" }} />
    <Providers>
      <Shell>{children}</Shell>
    </Providers>
    </>
  );
}
