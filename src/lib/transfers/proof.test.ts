import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { MAX_PROOF_BYTES, checkProof, safeName, sniffProofType } from "@/lib/transfers/proof";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31];
const bytes = (a: number[]) => new Uint8Array(a);

describe("sniffProofType", () => {
  it("recognises the four allowed types from their leading bytes", () => {
    expect(sniffProofType(bytes(PNG))).toBe("image/png");
    expect(sniffProofType(bytes(JPEG))).toBe("image/jpeg");
    expect(sniffProofType(bytes(WEBP))).toBe("image/webp");
    expect(sniffProofType(bytes(PDF))).toBe("application/pdf");
  });
  it("rejects HTML, SVG, RIFF that is not WebP, and short input", () => {
    expect(sniffProofType(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffProofType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffProofType(bytes([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]))).toBeNull();
    expect(sniffProofType(bytes([0x89]))).toBeNull();
  });
});

describe("safeName", () => {
  it("drops directories and unsafe characters", () => {
    expect(safeName("..\\..\\secret\\slip.png")).toBe("slip.png");
    expect(safeName("../../etc/passwd")).toBe("passwd");
    expect(safeName('a"b<c>.png')).toBe("abc.png");
    expect(safeName("")).toBe("proof");
    expect(safeName("x".repeat(300)).length).toBe(80);
  });
});

describe("checkProof", () => {
  it("accepts a real PNG and reports the sniffed type, not the file name", () => {
    const checked = checkProof({ name: "evidence.pdf", bytes: bytes(PNG) });
    expect(checked).toMatchObject({ name: "evidence.pdf", contentType: "image/png", size: PNG.length });
    expect(checked.data).toBeInstanceOf(Uint8Array);
  });
  it("refuses missing, empty, oversize and mislabelled files with friendly messages", () => {
    expect(() => checkProof(null)).toThrow("Upload your payment proof");
    expect(() => checkProof({ name: "a.png", bytes: new Uint8Array(0) })).toThrow("Upload your payment proof");
    const big = new Uint8Array(MAX_PROOF_BYTES + 1);
    big.set(PNG);
    expect(() => checkProof({ name: "a.png", bytes: big })).toThrow("The file is too large (maximum 4 MB)");
    expect(() => checkProof({ name: "a.png", bytes: new TextEncoder().encode("<html>") })).toThrow("Upload a PNG, JPEG, WebP or PDF file");
    expect(() => checkProof(null)).toThrow(ValidationError);
  });
  it("limits proofs to 4 MB: exactly 4 MB passes, one byte more is refused", () => {
    expect(MAX_PROOF_BYTES).toBe(4 * 1024 * 1024);
    const over = new Uint8Array(4 * 1024 * 1024 + 1);
    over.set(PNG);
    expect(() => checkProof({ name: "a.png", bytes: over })).toThrow("The file is too large (maximum 4 MB)");
    expect(checkProof({ name: "a.png", bytes: over.subarray(0, 4 * 1024 * 1024) }).size).toBe(4 * 1024 * 1024);
  });
  it("accepts a file of exactly the maximum size", () => {
    const edge = new Uint8Array(MAX_PROOF_BYTES);
    edge.set(PNG);
    expect(checkProof({ name: "edge.png", bytes: edge }).size).toBe(MAX_PROOF_BYTES);
  });
});
