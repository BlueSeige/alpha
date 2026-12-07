-- CreateEnum
CREATE TYPE "TransferKind" AS ENUM ('DEPOSIT', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "TransferMethod" AS ENUM ('CRYPTO', 'BANK', 'BUY_CRYPTO');

-- CreateEnum
CREATE TYPE "TransferStatus" AS ENUM ('PENDING', 'COMPLETED', 'DECLINED');

-- CreateTable
CREATE TABLE "Transfer" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "TransferKind" NOT NULL,
    "method" "TransferMethod" NOT NULL,
    "provider" TEXT,
    "assetId" TEXT NOT NULL,
    "network" TEXT,
    "address" TEXT,
    "bankCountry" TEXT,
    "bankDetails" TEXT,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(38,18) NOT NULL,
    "creditedAmount" DECIMAL(38,18),
    "usdValue" DECIMAL(38,18) NOT NULL,
    "status" "TransferStatus" NOT NULL DEFAULT 'PENDING',
    "declineReason" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransferProof" (
    "transferId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "TransferProof_pkey" PRIMARY KEY ("transferId")
);

-- CreateTable
CREATE TABLE "BankDetail" (
    "id" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "recipientName" TEXT NOT NULL,
    "recipientAddress" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "routingNumber" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankDetail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Transfer_reference_key" ON "Transfer"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Transfer_idempotencyKey_key" ON "Transfer"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Transfer_userId_createdAt_idx" ON "Transfer"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Transfer_kind_status_createdAt_idx" ON "Transfer"("kind", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BankDetail_country_key" ON "BankDetail"("country");

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferProof" ADD CONSTRAINT "TransferProof_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "Transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules the application also enforces; the database is the last line of defence.
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_decided_consistent" CHECK (
  ("status" = 'PENDING' AND "decidedAt" IS NULL)
  OR ("status" <> 'PENDING' AND "decidedAt" IS NOT NULL AND "decidedBy" IS NOT NULL)
);
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_decline_reason" CHECK ("status" <> 'DECLINED' OR "declineReason" IS NOT NULL);
ALTER TABLE "TransferProof" ADD CONSTRAINT "TransferProof_size_limit" CHECK (octet_length("data") <= 5242880);
