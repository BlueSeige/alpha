-- Identity verification (KYC): submissions with their uploaded documents.
CREATE TYPE "KycStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "KycDocType" AS ENUM ('PASSPORT', 'ID_CARD', 'DRIVING_LICENCE');
CREATE TYPE "KycSide" AS ENUM ('FRONT', 'BACK', 'SELFIE');

CREATE TABLE "KycSubmission" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "docType" "KycDocType" NOT NULL,
    "status" "KycStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KycSubmission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "KycDocument" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "side" "KycSide" NOT NULL,
    "name" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "KycDocument_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KycSubmission_userId_createdAt_idx" ON "KycSubmission"("userId", "createdAt" DESC);
CREATE INDEX "KycSubmission_status_createdAt_idx" ON "KycSubmission"("status", "createdAt");
CREATE UNIQUE INDEX "KycDocument_submissionId_side_key" ON "KycDocument"("submissionId", "side");
-- One submission under review per user.
CREATE UNIQUE INDEX "KycSubmission_one_pending" ON "KycSubmission"("userId") WHERE "status" = 'PENDING';

ALTER TABLE "KycSubmission" ADD CONSTRAINT "KycSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "KycDocument" ADD CONSTRAINT "KycDocument_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "KycSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KycSubmission" ADD CONSTRAINT "KycSubmission_reject_reason" CHECK ("status" <> 'REJECTED' OR ("rejectReason" IS NOT NULL AND length(btrim("rejectReason")) > 0));
ALTER TABLE "KycDocument" ADD CONSTRAINT "KycDocument_size_cap" CHECK ("size" > 0 AND "size" <= 5242880);
