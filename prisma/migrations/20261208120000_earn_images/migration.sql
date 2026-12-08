-- The picture an administrator uploaded for a copy-trading expert or a real-estate project. The bytes live in the database (like KYC documents).
CREATE TABLE "EarnImage" (
  "id" TEXT NOT NULL,
  "productId" TEXT,
  "contentType" TEXT NOT NULL,
  "bytes" BYTEA NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "uploadedBy" TEXT NOT NULL,
  CONSTRAINT "EarnImage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EarnImage_contentType_check" CHECK ("contentType" IN ('image/jpeg', 'image/png', 'image/webp'))
);
CREATE INDEX "EarnImage_productId_idx" ON "EarnImage"("productId");
ALTER TABLE "EarnImage" ADD CONSTRAINT "EarnImage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "EarnProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
