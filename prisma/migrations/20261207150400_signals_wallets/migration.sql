-- Signals (plans, purchases, trade ideas) and watch-only connected wallets.
CREATE TYPE "TradeIdeaStatus" AS ENUM ('ACTIVE', 'CLOSED');

CREATE TABLE "SignalPlan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "priceUsd" DECIMAL(38,18) NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "strength" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignalPlan_pkey" PRIMARY KEY ("id")
);

-- One row per purchase, on the account that paid. History: never changed or deleted.
CREATE TABLE "SignalPurchase" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "priceUsd" DECIMAL(38,18) NOT NULL,
    "strength" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignalPurchase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TradeIdea" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "direction" "TradeDirection" NOT NULL,
    "leverage" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "takeProfit" DECIMAL(38,18),
    "stopLoss" DECIMAL(38,18),
    "note" TEXT NOT NULL DEFAULT '',
    "status" "TradeIdeaStatus" NOT NULL DEFAULT 'ACTIVE',
    "publishedBy" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "TradeIdea_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConnectedWallet" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectedWallet_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SignalPlan_enabled_sortOrder_idx" ON "SignalPlan"("enabled", "sortOrder");
CREATE UNIQUE INDEX "SignalPurchase_reference_key" ON "SignalPurchase"("reference");
CREATE UNIQUE INDEX "SignalPurchase_idempotencyKey_key" ON "SignalPurchase"("idempotencyKey");
CREATE INDEX "SignalPurchase_accountId_endsAt_idx" ON "SignalPurchase"("accountId", "endsAt" DESC);
CREATE INDEX "SignalPurchase_userId_createdAt_idx" ON "SignalPurchase"("userId", "createdAt" DESC);
CREATE INDEX "TradeIdea_status_planId_idx" ON "TradeIdea"("status", "planId");
CREATE UNIQUE INDEX "ConnectedWallet_userId_network_address_key" ON "ConnectedWallet"("userId", "network", "address");

ALTER TABLE "SignalPurchase" ADD CONSTRAINT "SignalPurchase_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SignalPurchase" ADD CONSTRAINT "SignalPurchase_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SignalPurchase" ADD CONSTRAINT "SignalPurchase_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SignalPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TradeIdea" ADD CONSTRAINT "TradeIdea_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SignalPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TradeIdea" ADD CONSTRAINT "TradeIdea_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConnectedWallet" ADD CONSTRAINT "ConnectedWallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules the application also enforces; the database is the last line of defence.
ALTER TABLE "SignalPlan" ADD CONSTRAINT "SignalPlan_strength_range" CHECK ("strength" BETWEEN 0 AND 100);
ALTER TABLE "SignalPlan" ADD CONSTRAINT "SignalPlan_price_positive" CHECK ("priceUsd" > 0);
ALTER TABLE "SignalPlan" ADD CONSTRAINT "SignalPlan_duration_min" CHECK ("durationDays" >= 1);
ALTER TABLE "SignalPlan" ADD CONSTRAINT "SignalPlan_name_present" CHECK (length(btrim("name")) > 0);
ALTER TABLE "SignalPurchase" ADD CONSTRAINT "SignalPurchase_price_positive" CHECK ("priceUsd" > 0);
ALTER TABLE "SignalPurchase" ADD CONSTRAINT "SignalPurchase_strength_range" CHECK ("strength" BETWEEN 0 AND 100);
ALTER TABLE "SignalPurchase" ADD CONSTRAINT "SignalPurchase_ends_after_start" CHECK ("endsAt" > "startsAt");
ALTER TABLE "TradeIdea" ADD CONSTRAINT "TradeIdea_leverage_range" CHECK ("leverage" BETWEEN 1 AND 100);
ALTER TABLE "TradeIdea" ADD CONSTRAINT "TradeIdea_duration_allowed" CHECK ("durationSeconds" IN (120, 600, 1800, 3600, 86400));
ALTER TABLE "TradeIdea" ADD CONSTRAINT "TradeIdea_targets_positive" CHECK (("takeProfit" IS NULL OR "takeProfit" > 0) AND ("stopLoss" IS NULL OR "stopLoss" > 0));
ALTER TABLE "TradeIdea" ADD CONSTRAINT "TradeIdea_expiry_after_publish" CHECK ("expiresAt" > "publishedAt");
ALTER TABLE "TradeIdea" ADD CONSTRAINT "TradeIdea_close_consistent" CHECK (
  ("status" = 'ACTIVE' AND "closedAt" IS NULL) OR ("status" = 'CLOSED' AND "closedAt" IS NOT NULL)
);
ALTER TABLE "ConnectedWallet" ADD CONSTRAINT "ConnectedWallet_network_known" CHECK ("network" IN ('ERC20', 'BEP20', 'TRC20', 'BITCOIN'));
ALTER TABLE "ConnectedWallet" ADD CONSTRAINT "ConnectedWallet_label_present" CHECK (length(btrim("label")) > 0);
ALTER TABLE "ConnectedWallet" ADD CONSTRAINT "ConnectedWallet_address_present" CHECK (length(btrim("address")) > 0);

CREATE TRIGGER "SignalPurchase_append_only" BEFORE UPDATE OR DELETE ON "SignalPurchase"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
