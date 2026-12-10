import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The "Share my journey" picture reads its fonts and logo from disk.
  outputFileTracingIncludes: {
    "/api/v1/cases/[id]/journey-card": ["./src/assets/**"],
    "/cases/[id]/journey-card": ["./src/assets/**"],
  },
  partialPrefetching: true,
  // Security headers on every response. The CSP limits framing, <base>, plugins and form targets
  // (it doesn't restrict scripts, so it can't break Next's inline scripts).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(), payment=(), usb=()" },
        ],
      },
    ];
  },
  // Document uploads (up to 4 MB each) go through server actions; Vercel caps a request at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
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
