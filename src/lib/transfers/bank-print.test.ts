import { describe, expect, it } from "vitest";
import { bankDetailsHtml, escapeHtml } from "@/lib/transfers/bank-print";

const bank = {
  country: "DE", countryName: "Germany", recipientName: "Primestone <b>GmbH</b>", recipientAddress: "Hauptstrasse 1 & Co",
  accountNumber: "DE00 1234", routingNumber: "BIC \"TEST\"", bankName: "Test Bank",
};

describe("escapeHtml", () => {
  it("escapes the five HTML metacharacters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("bankDetailsHtml", () => {
  it("contains every detail with the country, and never lets a value inject markup", () => {
    const html = bankDetailsHtml(bank, "Primestone Capitals");
    for (const label of ["Recipient name", "Recipient address", "Account number", "Routing number", "Bank name"]) expect(html).toContain(label);
    expect(html).toContain("Germany");
    expect(html).toContain("Primestone &lt;b&gt;GmbH&lt;/b&gt;");
    expect(html).toContain("Hauptstrasse 1 &amp; Co");
    expect(html).not.toContain("<b>GmbH</b>");
    expect(html).toContain("<title>Primestone Capitals bank transfer details</title>");
  });
});
