// Imported by next.config.ts with a relative path (the "@" alias is not available while the config loads): keep it free of other imports.

type Header = { key: string; value: string };
export type HeaderRule = { source: string; headers: Header[] };

/**
 * The Content-Security-Policy is deliberately limited to the directives that cannot break a page: no script-src or frame-src,
 * because the Trade page embeds TradingView (script + iframes), the optional chat widget loads a third-party script, and Next
 * injects inline scripts and (in development) uses eval. A strict script policy needs per-request nonces and a browser test
 * of every widget; that is left as a follow-up.
 */
const BASE_CSP = ["frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"];

/**
 * Uploaded documents (identity documents, payment proofs) are opened in a new tab and shown by the browser itself. Chrome's PDF
 * viewer is a plugin embedded in that response, and `object-src 'none'` on a PDF response leaves it blank. These responses are
 * a verified image or PDF served with nosniff, never HTML, so there is nothing for the directive to protect and it is dropped here.
 */
export const DOCUMENT_ROUTES = ["/api/kyc/:submissionId/:side", "/api/transfers/:id/proof"];

export function headerRules(production: boolean): HeaderRule[] {
  const global: Header[] = [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy", value: [...BASE_CSP, "object-src 'none'"].join("; ") },
    // Only in production: a browser must never pin plain-http localhost to https.
    ...(production ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
  ];
  // Next applies every matching rule in order and the last one wins for a repeated key, so these come after the global rule.
  const documents = DOCUMENT_ROUTES.map((source) => ({ source, headers: [{ key: "Content-Security-Policy", value: BASE_CSP.join("; ") }] }));
  return [{ source: "/:path*", headers: global }, ...documents];
}
