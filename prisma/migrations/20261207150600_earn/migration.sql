-- Earn engine: Stake, Mining, Real Estate and Copy trading share one product table and one position table.
-- Money moves only through the ledger (EARN_OPEN / EARN_CLOSE); no new bucket exists.
CREATE TYPE "EarnKind" AS ENUM ('STAKE', 'MINING', 'REAL_ESTATE', 'COPY');
CREATE TYPE "EarnCycle" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');
CREATE TYPE "EarnPositionStatus" AS ENUM ('ACTIVE', 'CLOSED');

CREATE TABLE "EarnProduct" (
    "id" TEXT NOT NULL,
    "kind" "EarnKind" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "assetId" TEXT NOT NULL,
    "roiPct" DECIMAL(10,4) NOT NULL,
    "termDays" INTEGER,
    "cycle" "EarnCycle" NOT NULL DEFAULT 'DAILY',
    "minAmount" DECIMAL(38,18) NOT NULL,
    "maxAmount" DECIMAL(38,18),
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "hashrateGhsPerUnit" DECIMAL(38,18),
    "strategy" TEXT,
    "location" TEXT,
    "profile" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EarnProduct_pkey" PRIMARY KEY ("id")
);

-- One row per stake, mining contract, investment or copy allocation. The economics (ROI, term, profit share) are copied from the
-- product at the moment of opening, so editing a product never changes a running position.
CREATE TABLE "EarnPosition" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "kind" "EarnKind" NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "principal" DECIMAL(38,18) NOT NULL,
    "roiPct" DECIMAL(10,4) NOT NULL,
    "termDays" INTEGER,
    "profitSharePct" DECIMAL(10,4),
    "startedAt" TIMESTAMP(3) NOT NULL,
    "maturesAt" TIMESTAMP(3),
    "status" "EarnPositionStatus" NOT NULL DEFAULT 'ACTIVE',
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "payout" DECIMAL(38,18),
    "pnl" DECIMAL(38,18),
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EarnPosition_pkey" PRIMARY KEY ("id")
);

-- A result an administrator enters for a copy-trading expert (shown as the expert's "Trades"). History: never changed or deleted.
CREATE TABLE "CopyResult" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "percent" DECIMAL(10,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CopyResult_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EarnProduct_kind_enabled_sortOrder_idx" ON "EarnProduct"("kind", "enabled", "sortOrder");
CREATE UNIQUE INDEX "EarnPosition_reference_key" ON "EarnPosition"("reference");
CREATE UNIQUE INDEX "EarnPosition_idempotencyKey_key" ON "EarnPosition"("idempotencyKey");
CREATE INDEX "EarnPosition_userId_kind_status_idx" ON "EarnPosition"("userId", "kind", "status");
CREATE INDEX "EarnPosition_accountId_kind_startedAt_idx" ON "EarnPosition"("accountId", "kind", "startedAt" DESC);
CREATE INDEX "EarnPosition_status_maturesAt_idx" ON "EarnPosition"("status", "maturesAt");
CREATE INDEX "EarnPosition_productId_idx" ON "EarnPosition"("productId");
CREATE INDEX "CopyResult_productId_createdAt_idx" ON "CopyResult"("productId", "createdAt" DESC);

ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_productId_fkey" FOREIGN KEY ("productId") REFERENCES "EarnProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CopyResult" ADD CONSTRAINT "CopyResult_productId_fkey" FOREIGN KEY ("productId") REFERENCES "EarnProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the application also enforces; the database is the last line of defence.
ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_roi_range" CHECK ("roiPct" >= 0 AND "roiPct" <= 1000);
ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_min_positive" CHECK ("minAmount" > 0);
ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_max_ge_min" CHECK ("maxAmount" IS NULL OR "maxAmount" >= "minAmount");
ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_term_positive" CHECK ("termDays" IS NULL OR "termDays" >= 1);
ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_term_present" CHECK ("kind" = 'COPY' OR "termDays" IS NOT NULL);
ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_name_present" CHECK (length(btrim("name")) > 0);
ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_hashrate_nonnegative" CHECK ("hashrateGhsPerUnit" IS NULL OR "hashrateGhsPerUnit" >= 0);

ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_principal_positive" CHECK ("principal" > 0);
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_roi_range" CHECK ("roiPct" >= 0 AND "roiPct" <= 1000);
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_matures_present" CHECK ("maturesAt" IS NOT NULL OR "kind" = 'COPY');
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_matures_after_start" CHECK ("maturesAt" IS NULL OR "maturesAt" > "startedAt");
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_payout_nonnegative" CHECK ("payout" IS NULL OR "payout" >= 0);
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_share_range" CHECK ("profitSharePct" IS NULL OR ("profitSharePct" >= 0 AND "profitSharePct" <= 100));
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_close_consistent" CHECK (
  ("status" = 'ACTIVE' AND "closedAt" IS NULL AND "payout" IS NULL AND "pnl" IS NULL)
  OR ("status" = 'CLOSED' AND "closedAt" IS NOT NULL AND "payout" IS NOT NULL AND "pnl" IS NOT NULL)
);

ALTER TABLE "CopyResult" ADD CONSTRAINT "CopyResult_percent_range" CHECK ("percent" > -100 AND "percent" <= 100);
ALTER TABLE "CopyResult" ADD CONSTRAINT "CopyResult_reason_present" CHECK (length(btrim("reason")) > 0);

CREATE TRIGGER "CopyResult_append_only" BEFORE UPDATE OR DELETE ON "CopyResult"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
