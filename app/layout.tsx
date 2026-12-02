import type { Metadata, Viewport } from "next";
import { Geist_Mono, Mona_Sans } from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { SITE } from "@/lib/site";
import RegisterSW from "@/components/RegisterSW";
import ErrorReporter from "@/components/ErrorReporter";
import NoticeBanner from "@/components/NoticeBanner";
import { PublicNav } from "@/components/PublicChrome";
import PublicFooterGate from "@/components/PublicFooterGate";
import SiteFooter from "@/components/landing/SiteFooter";

const sans = Mona_Sans({ subsets: ["latin"], variable: "--font-sans", axes: ["wdth"] });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  applicationName: "Amphora",
  keywords: ["Amphora", "Elysium", "Hyperliquid", "HyperEVM", "HYPE", "kHYPE", "lending", "borrow aggregator", "safe LTV", "order-book depth", "delta-neutral", "DeFi"],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  title: { default: "Amphora · Safer borrowing on Hyperliquid", template: "%s · Amphora" },
  description: "Find the cheapest loan across every HyperEVM lender, sized to real order-book depth, with a keeper that steps in before liquidation.",
  openGraph: { title: "Amphora · Safer borrowing on Hyperliquid", description: "Find the cheapest loan across every HyperEVM lender, sized to real order-book depth, with a keeper that steps in before liquidation.", url: SITE, siteName: "Amphora", type: "website" },
  twitter: { card: "summary_large_image", site: "@AmphoraMarkets", title: "Amphora", description: "Find the cheapest loan across every HyperEVM lender, sized to real order-book depth, with a keeper that steps in before liquidation." },
  icons: { icon: "/icon.svg", apple: [{ url: "/apple-icon.png", sizes: "180x180" }] },
  appleWebApp: { capable: true, title: "Amphora", statusBarStyle: "default" },
  formatDetection: { telephone: false }
};

export const viewport: Viewport = { themeColor: [{ color: "#0a1015" }], width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning className={`${sans.variable} ${mono.variable}`}>
      <head>
        {/* Dark by default; before first paint, switch to light if the visitor chose it. */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('amphora-theme');if(t==='light')document.documentElement.dataset.theme='light'}catch(e){}" }} />
      </head>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <NoticeBanner />
        <PublicNav />
        <div id="main" tabIndex={-1} style={{ outline: "none" }}>{children}</div>
        <PublicFooterGate><SiteFooter /></PublicFooterGate>
        <Analytics />
        <SpeedInsights />
        <RegisterSW />
        <ErrorReporter />
      </body>
    </html>
  );
}
