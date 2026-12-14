// next.config.ts
import { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// FIX: Point this to the root i18n.ts file
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** @type {import('next').NextConfig} */
const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    remotePatterns: [],
  },
  async headers() {
    const noindexHeaders = [
      {
        key: "X-Robots-Tag",
        value: "noindex, nofollow",
      },
    ];

    return [
      { source: "/imprint", headers: noindexHeaders },
      { source: "/:locale/imprint", headers: noindexHeaders },
      { source: "/privacy_policy", headers: noindexHeaders },
      { source: "/:locale/privacy_policy", headers: noindexHeaders },
    ];
  },
};

export default withNextIntl(nextConfig);
