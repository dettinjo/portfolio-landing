// src/app/[locale]/layout.tsx
import "../globals.css";
// import "devicon/devicon.min.css"; // Removed unused css
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "@/components/Theme-Provider";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import Script from "next/script";

import { NextIntlClientProvider } from "next-intl";
import {
  getMessages,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import { isValidLocale, routing } from "@/i18n/routing";
import { ownerFirstName } from "@/lib/owner";
import { AnalyticsEnhancer } from "@/components/analytics/AnalyticsEnhancer";
import { notFound } from "next/navigation";
import React from "react";

// NEW: Enable SSG by statically generating params for all locales
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

const inter = Inter({ subsets: ["latin"] });

// This metadata function receives resolved params, so its signature is correct.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "HomePageSEO" });

  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "";
  return {
    title: t("title", { name: ownerFirstName }),
    description: t("description", { name: ownerFirstName }),
    alternates: {
      canonical: `https://${rootDomain}`,
      languages: {
        en: `https://${rootDomain}`,
        de: `https://${rootDomain}/de`,
        "x-default": `https://${rootDomain}`,
      },
    },
  };
}

// FIX 2: The layout component's props are reverted to their original structure,
// accepting 'params' as a Promise.
export default async function RootLocaleLayout({
  children,
  params, // Kept as a Promise
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>; // This is the correct type
}>) {
  // Await the promise to get the locale
  const { locale } = await params;

  if (!isValidLocale(locale)) {
    notFound();
  }
  setRequestLocale(locale);
  const messages = await getMessages();

  const umamiWebsiteId = process.env.UMAMI_WEBSITE_ID;
  const umamiDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0];

  return (
    <html lang={locale} suppressHydrationWarning>
      <body
        className={cn(
          "min-h-screen bg-background font-sans antialiased",
          inter.className
        )}
      >
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
          <NextIntlClientProvider locale={locale} messages={messages}>
            <AnalyticsEnhancer />
            {children}
          </NextIntlClientProvider>
        </ThemeProvider>
        <Analytics />
        <SpeedInsights />
        {umamiWebsiteId && (
          <>
            <Script
              src="/api/sys-client"
              data-website-id={umamiWebsiteId}
              data-domains={umamiDomain || undefined}
              data-performance="true"
              strategy="afterInteractive"
            />
            <Script
              src="/api/sys-rec/recorder.js"
              data-website-id={umamiWebsiteId}
              data-host-url="/api/sys-rec"
              strategy="lazyOnload"
            />
          </>
        )}
      </body>
    </html>
  );
}
