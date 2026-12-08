import type { PrismaClient } from "@/generated/prisma/client";
import { EARN_IMAGE_MAX_BYTES, EARN_IMAGE_TYPES } from "@/lib/earn/art";
import { ValidationError } from "@/lib/ledger/errors";
import { sniffProofType } from "@/lib/transfers/proof";

export type EarnImageInput = { name: string; bytes: Uint8Array };
export type CheckedEarnImage = { contentType: (typeof EARN_IMAGE_TYPES)[number]; size: number; data: Uint8Array<ArrayBuffer> };

const isImageType = (type: string | null): type is (typeof EARN_IMAGE_TYPES)[number] => EARN_IMAGE_TYPES.some((allowed) => allowed === type);

/** The type comes from the file's own leading bytes (PNG, JPEG or WebP); the file name and the browser's claim are ignored. */
export function checkEarnImage(input: EarnImageInput): CheckedEarnImage {
  if (input.bytes.byteLength === 0) throw new ValidationError("Choose a picture to upload");
  if (input.bytes.byteLength > EARN_IMAGE_MAX_BYTES) throw new ValidationError("The picture is too large (maximum 1.5 MB)");
  const contentType = sniffProofType(input.bytes);
  if (!isImageType(contentType)) throw new ValidationError("Upload a PNG, JPEG or WebP picture");
  return { contentType, size: input.bytes.byteLength, data: new Uint8Array(input.bytes) };
}

/** An uploaded picture for the public route, or null when the id is unknown. Pictures are not sensitive. */
export async function readEarnImage(db: PrismaClient, id: string): Promise<{ contentType: string; bytes: Uint8Array<ArrayBuffer>; size: number } | null> {
  const row = await db.earnImage.findUnique({ where: { id }, select: { contentType: true, bytes: true, sizeBytes: true } });
  return row ? { contentType: row.contentType, bytes: new Uint8Array(row.bytes), size: row.sizeBytes } : null;
}
