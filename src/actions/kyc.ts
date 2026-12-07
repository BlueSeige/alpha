"use server";

import { text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/ledger/errors";
import { KYC_SIDES, type KycSideValue } from "@/lib/kyc/labels";
import { submitKyc, type KycFiles } from "@/lib/kyc/submit";
import { MAX_PROOF_BYTES } from "@/lib/transfers/proof";
import { runUserAction } from "@/lib/user-action";

const FIELD: Record<KycSideValue, string> = { FRONT: "front", BACK: "back", SELFIE: "selfie" };

/** Checks the sizes before reading any file, so an oversize upload is never pulled into memory. */
async function filesFrom(fd: FormData): Promise<KycFiles> {
  const picked = KYC_SIDES.flatMap((side) => {
    const file = fd.get(FIELD[side]);
    return file instanceof File && file.size > 0 ? [{ side, file }] : [];
  });
  if (picked.some(({ file }) => file.size > MAX_PROOF_BYTES)) throw new ValidationError("The file is too large (maximum 4 MB)");
  if (picked.reduce((sum, { file }) => sum + file.size, 0) > MAX_PROOF_BYTES) {
    throw new ValidationError("The files are too large together (maximum 4 MB in total)");
  }
  const files: KycFiles = {};
  for (const { side, file } of picked) files[side] = { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  return files;
}

export async function submitKycAction(fd: FormData) {
  return runUserAction(async (user) => {
    await submitKyc(prisma, { userId: user.id, docType: text(fd, "docType"), files: await filesFrom(fd) });
    return "Documents submitted. We will notify you when they have been reviewed.";
  });
}
