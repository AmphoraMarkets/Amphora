import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Outfit } from "next/font/google";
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

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });
const brand = Outfit({ subsets: ["latin"], weight: ["600"], variable: "--font-brand" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  applicationName: "Amphora",
  keywords: ["Amphora", "Elysium", "Hyperliquid", "HyperEVM", "HYPE", "kHYPE", "lending", "borrow aggregator", "safe LTV", "order-book depth", "delta-neutral", "DeFi"],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  title: { default: "Amphora · Credit that knows the market", template: "%s · Amphora" },
  description: "Borrow at the best rate across every lender in the Hyperliquid stack, with limits set by real order-book depth. Built on Elysium.",
  openGraph: { title: "Amphora · Credit that knows the market", description: "Depth-aware credit and yield on Elysium.", url: SITE, siteName: "Amphora", type: "website" },
  twitter: { card: "summary_large_image", site: "@AmphoraMarkets", title: "Amphora", description: "Depth-aware credit and yield on Elysium." },
  icons: { icon: "/icon.svg", apple: [{ url: "/apple-icon.png", sizes: "180x180" }] },
  appleWebApp: { capable: true, title: "Amphora", statusBarStyle: "default" },
  formatDetection: { telephone: false }
};

export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F7FAFA" }, { media: "(prefers-color-scheme: dark)", color: "#0b1422" }], width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable} ${brand.variable}`}>
      <head>
        {/* Before first paint: the visitor's saved choice, else the device setting. */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('amphora-theme');if(t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.dataset.theme='dark'}catch(e){}" }} />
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
