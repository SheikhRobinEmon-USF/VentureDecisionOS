import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AppProviders } from "@/providers/app-providers";
import { AppShell } from "@/components/shell";

export const metadata: Metadata = {
  title: { default: "Venture Decision OS", template: "%s | Venture Decision OS" },
  description: "Auditable, reproducible, geographically aware venture decisions: sourced evidence, independent review, deterministic economics and locked forecasts.",
  robots: process.env.NEXT_PUBLIC_APP_MODE === "demo" ? { index: true, follow: true } : { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#151a2b", colorScheme: "dark light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="ink" suppressHydrationWarning>
      <body>
        <AppProviders>
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
