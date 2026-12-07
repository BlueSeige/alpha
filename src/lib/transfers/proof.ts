import { ValidationError } from "@/lib/ledger/errors";
import { MAX_PROOF_BYTES } from "@/lib/transfers/labels";

export { MAX_PROOF_BYTES };

export type ProofType = "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
export type ProofInput = { name: string; bytes: Uint8Array };
export type CheckedProof = { name: string; contentType: ProofType; size: number; data: Uint8Array<ArrayBuffer> };

/** The type comes from the file's own leading bytes; the name and the browser's claim are ignored. */
export function sniffProofType(bytes: Uint8Array): ProofType | null {
  const at = (signature: number[], offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (at([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  return null;
}

/** A display name only. It is never used as a path. */
export function safeName(raw: string): string {
  const last = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = last.replace(/[^\w.\- ()]/g, "").trim().slice(0, 80);
  return cleaned || "proof";
}

export function checkProof(input: ProofInput | null | undefined): CheckedProof {
  if (!input || input.bytes.byteLength === 0) throw new ValidationError("Upload your payment proof");
  if (input.bytes.byteLength > MAX_PROOF_BYTES) throw new ValidationError("The file is too large (maximum 4 MB)");
  const contentType = sniffProofType(input.bytes);
  if (!contentType) throw new ValidationError("Upload a PNG, JPEG, WebP or PDF file");
  return { name: safeName(input.name), contentType, size: input.bytes.byteLength, data: new Uint8Array(input.bytes) };
}
