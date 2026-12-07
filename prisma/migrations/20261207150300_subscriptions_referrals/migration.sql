-- Subscriptions (Starter and Prime plans) and the referral programme.
-- Plan configuration, seeded with the two plans an administrator can edit.
CREATE TABLE "SubscriptionPlan" (
    "plan" "Plan" NOT NULL,
    "name" TEXT NOT NULL,
    "priceUsd" DECIMAL(38,18) NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("plan")
);

-- One row per purchase or renewal. History: never changed or deleted.
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "plan" "Plan" NOT NULL,
    "priceUsd" DECIMAL(38,18) NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralClaim" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountUsd" DECIMAL(38,18) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralClaim_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReferralCommission" (
    "id" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "refereeId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "ratePct" DECIMAL(5,2) NOT NULL,
    "amountUsd" DECIMAL(38,18) NOT NULL,
    "claimId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralCommission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedBy" TEXT,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

ALTER TABLE "user" ADD COLUMN "planExpiresAt" TIMESTAMP(3);
ALTER TABLE "user" ADD COLUMN "referralCode" TEXT;
ALTER TABLE "user" ADD COLUMN "referredById" TEXT;

CREATE UNIQUE INDEX "Subscription_reference_key" ON "Subscription"("reference");
CREATE UNIQUE INDEX "Subscription_idempotencyKey_key" ON "Subscription"("idempotencyKey");
CREATE INDEX "Subscription_userId_createdAt_idx" ON "Subscription"("userId", "createdAt" DESC);
CREATE INDEX "ReferralClaim_userId_createdAt_idx" ON "ReferralClaim"("userId", "createdAt" DESC);
CREATE UNIQUE INDEX "ReferralCommission_subscriptionId_key" ON "ReferralCommission"("subscriptionId");
CREATE INDEX "ReferralCommission_referrerId_claimId_idx" ON "ReferralCommission"("referrerId", "claimId");
CREATE UNIQUE INDEX "user_referralCode_key" ON "user"("referralCode");
CREATE INDEX "user_referredById_idx" ON "user"("referredById");

ALTER TABLE "user" ADD CONSTRAINT "user_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralClaim" ADD CONSTRAINT "ReferralClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_refereeId_fkey" FOREIGN KEY ("refereeId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ReferralClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules the application also enforces; the database is the last line of defence.
ALTER TABLE "SubscriptionPlan" ADD CONSTRAINT "SubscriptionPlan_price_nonnegative" CHECK ("priceUsd" >= 0);
ALTER TABLE "SubscriptionPlan" ADD CONSTRAINT "SubscriptionPlan_duration_nonnegative" CHECK ("durationDays" >= 0);
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_price_positive" CHECK ("priceUsd" > 0);
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_ends_after_start" CHECK ("endsAt" > "startsAt");
ALTER TABLE "ReferralClaim" ADD CONSTRAINT "ReferralClaim_amount_positive" CHECK ("amountUsd" > 0);
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_amount_positive" CHECK ("amountUsd" > 0);
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_rate_range" CHECK ("ratePct" >= 0 AND "ratePct" <= 50);
ALTER TABLE "ReferralCommission" ADD CONSTRAINT "ReferralCommission_not_self" CHECK ("referrerId" <> "refereeId");
ALTER TABLE "user" ADD CONSTRAINT "user_not_self_referred" CHECK ("referredById" IS NULL OR "referredById" <> "id");

-- Subscriptions and claims are history, like the ledger.
CREATE TRIGGER "Subscription_append_only" BEFORE UPDATE OR DELETE ON "Subscription"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "ReferralClaim_append_only" BEFORE UPDATE OR DELETE ON "ReferralClaim"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- A commission is never deleted, and its only change is being claimed once (claimId from NULL to a claim).
CREATE OR REPLACE FUNCTION referral_commission_claim_once() RETURNS trigger AS $$
BEGIN
  IF OLD."claimId" IS NOT NULL
     OR NEW."claimId" IS NULL
     OR NEW."id" <> OLD."id" OR NEW."referrerId" <> OLD."referrerId" OR NEW."refereeId" <> OLD."refereeId"
     OR NEW."subscriptionId" <> OLD."subscriptionId" OR NEW."ratePct" <> OLD."ratePct" OR NEW."amountUsd" <> OLD."amountUsd" THEN
    RAISE EXCEPTION 'Referral commission % can only be claimed once and otherwise never changes', OLD."id"
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ReferralCommission_claim_once" BEFORE UPDATE ON "ReferralCommission"
  FOR EACH ROW EXECUTE FUNCTION referral_commission_claim_once();
CREATE TRIGGER "ReferralCommission_no_delete" BEFORE DELETE ON "ReferralCommission"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Seed: the two plans and the commission rate.
INSERT INTO "SubscriptionPlan" ("plan", "name", "priceUsd", "durationDays", "features", "enabled") VALUES
  ('STARTER', 'Starter', 0, 0, ARRAY['Trading, markets and conversions', 'Deposits and withdrawals', 'Signals, staking and cold storage']::TEXT[], true),
  ('PRIME', 'Prime', 49, 30, ARRAY['Everything in Starter', 'Follow copy-trading experts', 'Priority features as they launch']::TEXT[], true);
INSERT INTO "PlatformSetting" ("key", "value") VALUES ('referral.commissionPct', '10');
