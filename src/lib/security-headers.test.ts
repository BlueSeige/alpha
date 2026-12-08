import { describe, expect, it } from "vitest";
import { DOCUMENT_ROUTES, headerRules } from "@/lib/security-headers";

type Rule = { source: string; headers: { key: string; value: string }[] };
const csp = (rule: Rule) => rule.headers.find((header) => header.key === "Content-Security-Policy")?.value ?? "";

describe("headerRules", () => {
  const rules: Rule[] = headerRules(false);

  it("keeps object-src 'none' in the global policy for pages", () => {
    expect(rules[0].source).toBe("/:path*");
    expect(csp(rules[0])).toContain("object-src 'none'");
  });

  it("adds a later, document-specific policy without object-src, so Chrome's PDF viewer is not blanked", () => {
    expect(DOCUMENT_ROUTES).toEqual(["/api/kyc/:submissionId/:side", "/api/transfers/:id/proof"]);
    // Next applies matching rules in order and the last one wins for a repeated key, so the document rules must come after the global one.
    const docRules = rules.slice(1);
    expect(docRules.map((rule) => rule.source)).toEqual(DOCUMENT_ROUTES);
    for (const rule of docRules) {
      expect(rules.indexOf(rule)).toBeGreaterThan(0);
      expect(csp(rule)).not.toContain("object-src");
      // Everything else stays: no framing, no base or form tricks.
      expect(csp(rule)).toContain("frame-ancestors 'none'");
      expect(csp(rule)).toContain("base-uri 'self'");
      expect(csp(rule)).toContain("form-action 'self'");
    }
  });

  it("keeps the other security headers on the document routes", () => {
    for (const rule of rules.slice(1)) {
      const keys = rule.headers.map((header) => header.key);
      expect(keys).toEqual(["Content-Security-Policy"]);
    }
  });

  it("adds HSTS only in production", () => {
    const has = (production: boolean) => headerRules(production)[0].headers.some((header) => header.key === "Strict-Transport-Security");
    expect(has(false)).toBe(false);
    expect(has(true)).toBe(true);
  });
});
