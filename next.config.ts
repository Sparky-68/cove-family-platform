import type { NextConfig } from "next";
const config: NextConfig = {
  output: process.env.COVE_CONTAINER === "1" ? "standalone" : undefined,
  skipTrailingSlashRedirect: true,
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries({
          "X-Frame-Options": "DENY",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
          // Content-Security-Policy is generated per request in src/proxy.ts
          // (nonce-based strict CSP; see src/csp.ts) so scripts carry fresh
          // nonces. A static header here would duplicate it and conflict.
        }).map(([key, value]) => ({ key, value })),
      },
    ];
  },
};
export default config;
