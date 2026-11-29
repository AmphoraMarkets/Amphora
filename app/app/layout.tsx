import type { Metadata } from "next";
import Providers from "@/components/app/Providers";
import Shell from "@/components/app/Shell";

export const metadata: Metadata = { title: "App" };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <Shell>{children}</Shell>
    </Providers>
  );
}
