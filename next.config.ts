import type { NextConfig } from "next";

// Plain hardening headers. No script CSP: it would need a nonce on every page.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // The microphone is for this site only: Talk to Basket's speech-to-text is refused by the browser without it.
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // How long a tab fetched ahead of the tap is kept (components/TabsReady.tsx drops it sooner when the household changes).
  experimental: { staleTimes: { static: 1800 } },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // The worker file is never kept by the browser or a cache, so a new version is picked up at once.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
