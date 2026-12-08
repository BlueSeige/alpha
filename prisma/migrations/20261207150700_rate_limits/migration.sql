-- Better Auth's database-backed rate limiter (model "rateLimit": id, key, count, lastRequest in epoch milliseconds).
CREATE TABLE "rateLimit" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL,
  "lastRequest" BIGINT NOT NULL,
  CONSTRAINT "rateLimit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rateLimit_key_key" ON "rateLimit"("key");

-- A fixed-window counter for user actions: one row per key, reset when its window ends.
CREATE TABLE "ActionRateLimit" (
  "key" TEXT NOT NULL,
  "windowStart" TIMESTAMP(3) NOT NULL,
  "count" INTEGER NOT NULL,
  CONSTRAINT "ActionRateLimit_pkey" PRIMARY KEY ("key")
);
