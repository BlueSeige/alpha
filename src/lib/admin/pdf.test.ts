import { describe, expect, it } from "vitest";
import { BILLS, isBillKey } from "@/lib/admin/billing";
import { buildPdf, toAscii, wrapText } from "@/lib/admin/pdf";

const text = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);

describe("toAscii", () => {
  it("folds accents to plain ASCII and drops anything else", () => {
    expect(toAscii("Résumé — café")).toBe("Resume  cafe");
    expect(toAscii("plain ascii")).toBe("plain ascii");
    expect(toAscii("one\ntwo")).toBe("one\ntwo");
  });
});

describe("wrapText", () => {
  it("wraps words to the width and keeps empty paragraphs as blank lines", () => {
    expect(wrapText("the quick brown fox jumps", 10)).toEqual(["the quick", "brown fox", "jumps"]);
    expect(wrapText("one\n\ntwo", 20)).toEqual(["one", "", "two"]);
    expect(wrapText("   ", 20)).toEqual([""]);
  });

  it("keeps a word longer than the width whole on its own line", () => {
    expect(wrapText("supercalifragilistic expialidocious", 12)).toEqual(["supercalifragilistic", "expialidocious"]);
  });
});

describe("buildPdf", () => {
  it("writes a well-formed single-page PDF with the title and body", () => {
    const pdf = text(buildPdf("Monthly statement", "Here is your statement for December."));
    expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(pdf).toContain("(Monthly statement)");
    expect(pdf).toContain("Here is your statement for December.");
    expect(pdf).toContain("/Type /Catalog");
    expect(pdf).toContain("/BaseFont /Helvetica-Bold");
    const pages = pdf.match(/\/Type \/Page[^s]/g) ?? [];
    expect(pages).toHaveLength(1);
  });

  it("splits long bodies over several pages and escapes parentheses", () => {
    const body = Array.from({ length: 120 }, (_, i) => `Line ${i} (of the document)`).join("\n");
    const pdf = text(buildPdf("Big doc", body));
    const pages = pdf.match(/\/Type \/Page[^s]/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
    expect(pdf).toContain("\\(of the document\\)");
    expect(pdf).toContain("xref");
    expect(pdf).toContain("/Root 1 0 R");
  });

  it("falls back to a standing title when none is given", () => {
    expect(text(buildPdf("", "Body"))).toContain("(Document)");
  });
});

describe("BILLS", () => {
  it("lists the five documents with unique keys and names, and validates keys", () => {
    expect(BILLS.map((bill) => bill.key)).toEqual(["insurance", "ofac", "staking", "statement", "receipt"]);
    expect(new Set(BILLS.map((bill) => bill.name)).size).toBe(BILLS.length);
    for (const bill of BILLS) expect(bill.body.length).toBeGreaterThan(40);
    expect(isBillKey("receipt")).toBe(true);
    expect(isBillKey("nope")).toBe(false);
  });
});