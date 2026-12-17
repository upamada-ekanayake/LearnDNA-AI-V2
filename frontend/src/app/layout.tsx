import type { Metadata } from "next";
import type { ReactNode } from "react";
import AppHeader, { AppShellProvider } from "@/components/AppHeader";
import SkipLink from "@/components/SkipLink";
import "./globals.css";

export const metadata: Metadata = {
  title: "LearnDNA AI",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SkipLink />
        <AppShellProvider>
          <AppHeader />
          <div className="lg:pl-64">{children}</div>
        </AppShellProvider>
      </body>
    </html>
  );
}

