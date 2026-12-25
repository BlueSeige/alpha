-- Withdrawal codes: an admin prepares a code before a user can withdraw; each withdrawal request consumes one code.
-- Additive only: one new table, no changes to existing rows.
CREATE TABLE "WithdrawalCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "userId" TEXT,
    "usedById" TEXT,
    "usedAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WithdrawalCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WithdrawalCode_code_key" ON "WithdrawalCode"("code");
CREATE INDEX "WithdrawalCode_createdAt_idx" ON "WithdrawalCode"("createdAt" DESC);
CREATE INDEX "WithdrawalCode_userId_idx" ON "WithdrawalCode"("userId");

ALTER TABLE "WithdrawalCode" ADD CONSTRAINT "WithdrawalCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WithdrawalCode" ADD CONSTRAINT "WithdrawalCode_usedById_fkey" FOREIGN KEY ("usedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;