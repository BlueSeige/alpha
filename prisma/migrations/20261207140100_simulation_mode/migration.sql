-- Simulation mode: price history for admin-set prices, and the ADMIN_PRICE close reason in the Trade constraints.
CREATE TYPE "PriceChangeSource" AS ENUM ('ADMIN', 'LOAD');

CREATE TABLE "InstrumentPriceChange" (
    "id" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "oldPrice" DECIMAL(38,18),
    "newPrice" DECIMAL(38,18) NOT NULL,
    "source" "PriceChangeSource" NOT NULL,
    "actorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstrumentPriceChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InstrumentPriceChange_instrumentId_createdAt_idx" ON "InstrumentPriceChange"("instrumentId", "createdAt" DESC);

ALTER TABLE "InstrumentPriceChange" ADD CONSTRAINT "InstrumentPriceChange_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InstrumentPriceChange" ADD CONSTRAINT "InstrumentPriceChange_new_positive" CHECK ("newPrice" > 0);
ALTER TABLE "InstrumentPriceChange" ADD CONSTRAINT "InstrumentPriceChange_old_positive" CHECK ("oldPrice" IS NULL OR "oldPrice" > 0);
ALTER TABLE "InstrumentPriceChange" ADD CONSTRAINT "InstrumentPriceChange_changed" CHECK ("oldPrice" IS DISTINCT FROM "newPrice");
ALTER TABLE "InstrumentPriceChange" ADD CONSTRAINT "InstrumentPriceChange_reason_present" CHECK (length(btrim("reason")) > 0);

-- Append-only, like the ledger: a price change is history.
CREATE TRIGGER "InstrumentPriceChange_append_only" BEFORE UPDATE OR DELETE ON "InstrumentPriceChange"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Same constraint names as before; ADMIN_PRICE is simulated and has an actor too. Its exit price must be positive (Trade_exit_price is unchanged).
ALTER TABLE "Trade" DROP CONSTRAINT "Trade_simulated_only_admin_result";
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_simulated_only_admin_result" CHECK ("simulated" = COALESCE("closeReason" IN ('ADMIN_RESULT', 'ADMIN_PRICE'), false));
ALTER TABLE "Trade" DROP CONSTRAINT "Trade_admin_close_has_actor";
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_admin_close_has_actor" CHECK (
  "closeReason" IS NULL OR "closeReason" NOT IN ('ADMIN_LIVE', 'ADMIN_RESULT', 'ADMIN_PRICE') OR "closedBy" IS NOT NULL
);
