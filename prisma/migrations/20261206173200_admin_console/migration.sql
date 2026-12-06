-- CreateEnum
CREATE TYPE "RestrictionKind" AS ENUM ('SUSPENDED', 'WITHDRAWALS_LOCKED', 'TRADING_LOCKED');

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "isSample" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "UserRestriction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "RestrictionKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT NOT NULL,
    "liftedAt" TIMESTAMP(3),
    "liftedBy" TEXT,

    CONSTRAINT "UserRestriction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "popup" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "shownAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserRestriction_userId_kind_idx" ON "UserRestriction"("userId", "kind");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "UserRestriction" ADD CONSTRAINT "UserRestriction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A user has at most one ACTIVE restriction of each kind. Lifted rows are history.
CREATE UNIQUE INDEX "UserRestriction_active_unique" ON "UserRestriction" ("userId", "kind") WHERE "liftedAt" IS NULL;

-- Substring search on name and email (ILIKE '%x%') stays fast on large user tables.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "user_name_trgm" ON "user" USING gin ("name" gin_trgm_ops);
CREATE INDEX "user_email_trgm" ON "user" USING gin ("email" gin_trgm_ops);
