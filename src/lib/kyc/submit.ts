import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { loadUser } from "@/lib/admin/guard";
import { ValidationError } from "@/lib/ledger/errors";
import { isKycDocType, KYC_DOC_LABEL, KYC_SIDE_LABEL, requiredSides, type KycSideValue } from "@/lib/kyc/labels";
import { checkProof, MAX_PROOF_BYTES, type ProofInput } from "@/lib/transfers/proof";

export type KycFiles = Partial<Record<KycSideValue, ProofInput | null>>;

const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/**
 * Files a verification request. Missing files are reported first (so the "payment proof" wording of checkProof never shows),
 * the files together must fit in one 4 MB request, then each is checked from its own bytes. One request at a time per user:
 * the partial unique index refuses a second PENDING row.
 */
export async function submitKyc(
  db: PrismaClient,
  input: { userId: string; docType: string; files: KycFiles },
): Promise<{ id: string }> {
  if (!isKycDocType(input.docType)) throw new ValidationError("Choose a document type");
  const docType = input.docType;
  const sides = requiredSides(docType);
  for (const side of sides) {
    const file = input.files[side];
    if (!file || file.bytes.byteLength === 0) throw new ValidationError(`Upload the ${KYC_SIDE_LABEL[side].toLowerCase()}`);
  }
  const total = sides.reduce((sum, side) => sum + (input.files[side]?.bytes.byteLength ?? 0), 0);
  if (total > MAX_PROOF_BYTES) throw new ValidationError("The files are too large together (maximum 4 MB in total)");
  const checked = sides.map((side) => ({ side, proof: checkProof(input.files[side]) }));

  try {
    return await db.$transaction(async (tx) => {
      const user = await loadUser(tx, input.userId);
      if (user.verificationStatus === "VERIFIED") throw new ValidationError("Your identity is already verified");
      const submission = await tx.kycSubmission.create({
        data: {
          userId: user.id,
          docType,
          documents: {
            create: checked.map(({ side, proof }) => ({
              side,
              name: proof.name,
              contentType: proof.contentType,
              size: proof.size,
              data: proof.data,
            })),
          },
        },
        select: { id: true },
      });
      await tx.user.update({ where: { id: user.id }, data: { verificationStatus: "PENDING" } });
      await writeAudit(tx, {
        actorId: user.id,
        action: "kyc.submit",
        targetType: "KycSubmission",
        targetId: submission.id,
        userId: user.id,
        meta: { docType: KYC_DOC_LABEL[docType], files: checked.map(({ side, proof }) => ({ side, size: proof.size })) },
      });
      return submission;
    }, TX);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("You already have a verification under review");
    throw error;
  }
}
