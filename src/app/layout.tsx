import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { type ReactNode } from "react";
import { StyleNonce } from "@/components/app/style-nonce";
import { ToastProvider } from "@/components/ui/toast";

export const metadata: Metadata = {
  title: { default: "Dentalia CRM", template: "%s · Dentalia CRM" },
  description: "CRM for dental clinics",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#eef4f3" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={await getLocale()}>
      <body className="antialiased">
        <NextIntlClientProvider>
          <StyleNonce nonce={nonce} />
          <ToastProvider>{children}</ToastProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
