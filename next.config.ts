import type { NextConfig } from "next";

/**
 * Response headers for every route. The Content-Security-Policy is deliberately limited to the directives that cannot
 * break a page: no script-src or frame-src, because the Trade page embeds TradingView (script + iframes), the optional
 * chat widget loads a third-party script, and Next injects inline scripts and (in development) uses eval. A strict
 * script policy needs per-request nonces and a browser test of every widget; that is left as a follow-up.
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  // Only in production: a browser must never pin plain-http localhost to https.
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Proofs are limited to 4 MB (MAX_PROOF_BYTES; Vercel's request body cap is 4.5 MB). The Server Action body limit sits above that plus form overhead.
  experimental: { authInterrupts: true, serverActions: { bodySizeLimit: "5mb" } },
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
