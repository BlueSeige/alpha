-- CreateEnum
CREATE TYPE "InstrumentCategory" AS ENUM ('CRYPTO', 'STOCK', 'FOREX', 'COMMODITY');

-- CreateEnum
CREATE TYPE "TradeDirection" AS ENUM ('BUY', 'SELL');

-- CreateEnum
CREATE TYPE "TradeStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "TradeCloseReason" AS ENUM ('EXPIRY', 'TAKE_PROFIT', 'STOP_LOSS', 'USER', 'ADMIN_LIVE', 'ADMIN_RESULT');

-- CreateTable
CREATE TABLE "Instrument" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "InstrumentCategory" NOT NULL,
    "assetId" TEXT,
    "feedSymbol" TEXT,
    "invert" BOOLEAN NOT NULL DEFAULT false,
    "tradable" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "price" DECIMAL(38,18),
    "priceUpdatedAt" TIMESTAMP(3),
    "change24h" DECIMAL(38,18),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Instrument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Watchlist" (
    "userId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Watchlist_pkey" PRIMARY KEY ("userId","instrumentId")
);

-- CreateTable
CREATE TABLE "Trade" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "direction" "TradeDirection" NOT NULL,
    "stake" DECIMAL(38,18) NOT NULL,
    "leverage" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "entryPrice" DECIMAL(38,18) NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "takeProfit" DECIMAL(38,18),
    "stopLoss" DECIMAL(38,18),
    "status" "TradeStatus" NOT NULL DEFAULT 'OPEN',
    "closeReason" "TradeCloseReason",
    "exitPrice" DECIMAL(38,18),
    "pnl" DECIMAL(38,18),
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "Trade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Swap" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "fromAssetId" TEXT NOT NULL,
    "toAssetId" TEXT NOT NULL,
    "fromAmount" DECIMAL(38,18) NOT NULL,
    "toAmount" DECIMAL(38,18) NOT NULL,
    "fromPriceUsd" DECIMAL(38,18) NOT NULL,
    "toPriceUsd" DECIMAL(38,18) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "Swap_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Instrument_symbol_key" ON "Instrument"("symbol");

-- CreateIndex
CREATE INDEX "Instrument_category_sortOrder_idx" ON "Instrument"("category", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Trade_reference_key" ON "Trade"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Trade_idempotencyKey_key" ON "Trade"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Trade_userId_status_openedAt_idx" ON "Trade"("userId", "status", "openedAt");

-- CreateIndex
CREATE INDEX "Trade_status_expiresAt_idx" ON "Trade"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Trade_accountId_openedAt_idx" ON "Trade"("accountId", "openedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Swap_idempotencyKey_key" ON "Swap"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Swap_accountId_createdAt_idx" ON "Swap"("accountId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "Instrument" ADD CONSTRAINT "Instrument_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watchlist" ADD CONSTRAINT "Watchlist_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watchlist" ADD CONSTRAINT "Watchlist_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TradingAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_fromAssetId_fkey" FOREIGN KEY ("fromAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_toAssetId_fkey" FOREIGN KEY ("toAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the application also enforces; the database is the last line of defence.
ALTER TABLE "Instrument" ADD CONSTRAINT "Instrument_price_positive" CHECK ("price" IS NULL OR "price" > 0);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_stake_positive" CHECK ("stake" > 0);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_leverage_range" CHECK ("leverage" BETWEEN 1 AND 100);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_duration_allowed" CHECK ("durationSeconds" IN (120, 600, 1800, 3600, 86400));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_entry_positive" CHECK ("entryPrice" > 0);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_targets_positive" CHECK (("takeProfit" IS NULL OR "takeProfit" > 0) AND ("stopLoss" IS NULL OR "stopLoss" > 0));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_expiry_after_open" CHECK ("expiresAt" > "openedAt");
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_close_consistent" CHECK (
  ("status" = 'OPEN' AND "closeReason" IS NULL AND "closedAt" IS NULL AND "pnl" IS NULL AND "exitPrice" IS NULL)
  OR ("status" = 'CLOSED' AND "closeReason" IS NOT NULL AND "closedAt" IS NOT NULL AND "pnl" IS NOT NULL)
);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_exit_price" CHECK (
  "closeReason" IS NULL OR "closeReason" = 'ADMIN_RESULT' OR ("exitPrice" IS NOT NULL AND "exitPrice" > 0)
);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_loss_capped" CHECK ("pnl" IS NULL OR "pnl" >= -"stake");
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_simulated_only_admin_result" CHECK ("simulated" = ("closeReason" IS NOT DISTINCT FROM 'ADMIN_RESULT'));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_admin_close_has_actor" CHECK (
  "closeReason" IS NULL OR "closeReason" NOT IN ('ADMIN_LIVE', 'ADMIN_RESULT') OR "closedBy" IS NOT NULL
);
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_amounts_positive" CHECK ("fromAmount" > 0 AND "toAmount" > 0 AND "fromPriceUsd" > 0 AND "toPriceUsd" > 0);
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_distinct_assets" CHECK ("fromAssetId" <> "toAssetId");

-- A trade moves OPEN to CLOSED once: a closed row can never change again, and trades are never deleted.
CREATE OR REPLACE FUNCTION trade_close_once() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'CLOSED' THEN
    RAISE EXCEPTION 'Trade % is closed and cannot change', OLD."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Trade_close_once" BEFORE UPDATE ON "Trade"
  FOR EACH ROW EXECUTE FUNCTION trade_close_once();
CREATE TRIGGER "Trade_no_delete" BEFORE DELETE ON "Trade"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "Swap_append_only" BEFORE UPDATE OR DELETE ON "Swap"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
