import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { KycDocType, KycSide, KycStatus } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";
import { isKycSide } from "@/lib/kyc/labels";

type Tx = Prisma.TransactionClient;
const TX = { maxWait: 10_000, timeout: 20_000 };

export type KycQueueRow = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  docType: KycDocType;
  status: KycStatus;
  rejectReason: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  sides: KycSide[];
};

const include = {
  user: { select: { id: true, name: true, email: true } },
  documents: { select: { side: true } },
} satisfies Prisma.KycSubmissionInclude;

function toRow(row: Prisma.KycSubmissionGetPayload<{ include: typeof include }>): KycQueueRow {
  return {
    id: row.id,
    userId: row.user.id,
    userName: row.user.name,
    userEmail: row.user.email,
    docType: row.docType,
    status: row.status,
    rejectReason: row.rejectReason,
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
    sides: row.documents.map((d) => d.side),
  };
}

export async function listKycQueue(db: PrismaClient, actorId: string): Promise<{ pending: KycQueueRow[]; decided: KycQueueRow[] }> {
  await assertAdmin(db, actorId);
  const [pending, decided] = await Promise.all([
    db.kycSubmission.findMany({ where: { status: "PENDING" }, include, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 200 }),
    db.kycSubmission.findMany({ where: { status: { not: "PENDING" } }, include, orderBy: [{ decidedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { pending: pending.map(toRow), decided: decided.map(toRow) };
}

export async function pendingKycCount(db: PrismaClient, actorId: string): Promise<number> {
  await assertAdmin(db, actorId);
  return db.kycSubmission.count({ where: { status: "PENDING" } });
}

/** Takes the decision. Only a PENDING row matches, so of any simultaneous decisions exactly one proceeds; the rest roll back. */
async function claim(tx: Tx, submissionId: string, actorId: string, data: Prisma.KycSubmissionUpdateManyMutationInput) {
  const submission = await tx.kycSubmission.findUnique({ where: { id: submissionId }, select: { id: true, userId: true } });
  if (!submission) throw new NotFoundError("Unknown verification request");
  const result = await tx.kycSubmission.updateMany({
    where: { id: submissionId, status: "PENDING" },
    data: { decidedBy: actorId, decidedAt: new Date(), ...data },
  });
  if (result.count === 0) throw new ValidationError("This verification request has already been decided");
  return submission;
}

export async function approveKyc(db: PrismaClient, input: { actorId: string; submissionId: string }): Promise<{ userId: string }> {
  await assertAdmin(db, input.actorId);
  return db.$transaction(async (tx) => {
    const submission = await claim(tx, input.submissionId, input.actorId, { status: "APPROVED", rejectReason: null });
    await tx.user.update({ where: { id: submission.userId }, data: { verificationStatus: "VERIFIED" } });
    await tx.notification.create({
      data: {
        userId: submission.userId,
        title: "Identity verified",
        body: "Your identity has been verified. Thank you.",
        popup: false,
        createdBy: input.actorId,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: "kyc.approve", targetType: "KycSubmission", targetId: submission.id, userId: submission.userId,
    });
    return { userId: submission.userId };
  }, TX);
}

export async function rejectKyc(db: PrismaClient, input: { actorId: string; submissionId: string; reason: string }): Promise<{ userId: string }> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const submission = await claim(tx, input.submissionId, input.actorId, { status: "REJECTED", rejectReason: reason });
    // Back to Unverified, unless an administrator has already set another status by hand since the request was filed.
    await tx.user.updateMany({ where: { id: submission.userId, verificationStatus: "PENDING" }, data: { verificationStatus: "UNVERIFIED" } });
    await tx.notification.create({
      data: {
        userId: submission.userId,
        title: "Identity verification declined",
        body: `Your identity verification was declined: ${reason}. You can submit new documents from Settings, then Verification.`,
        popup: false,
        createdBy: input.actorId,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: "kyc.reject", targetType: "KycSubmission", targetId: submission.id, userId: submission.userId,
      meta: { reason },
    });
    return { userId: submission.userId };
  }, TX);
}

/** The owner or an admin. Every refusal is the same "Unknown document", so a stranger learns nothing about which ids exist. */
export async function readKycDocument(db: Db, viewerId: string, submissionId: string, side: string) {
  const viewer = await db.user.findUnique({ where: { id: viewerId }, select: { id: true, role: true } });
  const doc =
    viewer && isKycSide(side)
      ? await db.kycDocument.findUnique({
          where: { submissionId_side: { submissionId, side } },
          include: { submission: { select: { userId: true } } },
        })
      : null;
  if (!viewer || !doc || (doc.submission.userId !== viewer.id && viewer.role !== "ADMIN")) throw new NotFoundError("Unknown document");
  return { name: doc.name, contentType: doc.contentType, size: doc.size, data: doc.data };
}

export type MyKycStatus = {
  status: "UNVERIFIED" | "PENDING" | "VERIFIED";
  submittedAt: Date | null;
  rejection: { reason: string; decidedAt: Date | null } | null;
};

export async function myKycStatus(db: Db, userId: string): Promise<MyKycStatus> {
  const [user, latest] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { verificationStatus: true } }),
    db.kycSubmission.findFirst({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { status: true, rejectReason: true, decidedAt: true, createdAt: true } }),
  ]);
  if (!user) throw new NotFoundError("Unknown user");
  const status = user.verificationStatus;
  return {
    status,
    submittedAt: status === "PENDING" && latest?.status === "PENDING" ? latest.createdAt : null,
    rejection:
      status === "UNVERIFIED" && latest?.status === "REJECTED" && latest.rejectReason
        ? { reason: latest.rejectReason, decidedAt: latest.decidedAt }
        : null,
  };
}
