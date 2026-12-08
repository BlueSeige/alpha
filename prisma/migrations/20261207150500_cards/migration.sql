-- Display-only cards. No card number, CVV or PIN exists anywhere: only the last four digits and an expiry, set on approval.
CREATE TYPE "CardStatus" AS ENUM ('REQUESTED', 'ACTIVE', 'FROZEN', 'DECLINED', 'CANCELLED');

CREATE TABLE "Card" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "holderName" TEXT NOT NULL,
    "status" "CardStatus" NOT NULL DEFAULT 'REQUESTED',
    "last4" TEXT,
    "expMonth" INTEGER,
    "expYear" INTEGER,
    "declineReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Card_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Card_idempotencyKey_key" ON "Card"("idempotencyKey");
CREATE INDEX "Card_userId_requestedAt_idx" ON "Card"("userId", "requestedAt" DESC);
CREATE INDEX "Card_status_requestedAt_idx" ON "Card"("status", "requestedAt");

-- One live card per user: a request, an active card or a frozen card.
CREATE UNIQUE INDEX "Card_one_open" ON "Card"("userId") WHERE "status" IN ('REQUESTED', 'ACTIVE', 'FROZEN');

ALTER TABLE "Card" ADD CONSTRAINT "Card_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Card" ADD CONSTRAINT "Card_holder_present" CHECK (length(btrim("holderName")) > 0);
ALTER TABLE "Card" ADD CONSTRAINT "Card_last4_digits" CHECK ("last4" IS NULL OR "last4" ~ '^[0-9]{4}$');
ALTER TABLE "Card" ADD CONSTRAINT "Card_expiry_range" CHECK (
  ("expMonth" IS NULL OR "expMonth" BETWEEN 1 AND 12) AND ("expYear" IS NULL OR "expYear" BETWEEN 2000 AND 2100)
);
-- An approved (active or frozen) card always has its last four digits and expiry.
ALTER TABLE "Card" ADD CONSTRAINT "Card_issued_complete" CHECK (
  "status" NOT IN ('ACTIVE', 'FROZEN') OR ("last4" IS NOT NULL AND "expMonth" IS NOT NULL AND "expYear" IS NOT NULL)
);
