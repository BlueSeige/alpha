import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
