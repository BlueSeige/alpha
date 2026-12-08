-- Real estate is sold in share units so a project cannot be oversold. One unit costs the product's minAmount. The units sold are
-- claimed with a conditional UPDATE in the same transaction as the posting; these CHECKs are the last line of defence.
ALTER TABLE "EarnProduct" ADD COLUMN "totalUnits" INTEGER;
ALTER TABLE "EarnProduct" ADD COLUMN "unitsSold" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EarnPosition" ADD COLUMN "units" INTEGER;

ALTER TABLE "EarnProduct" ADD CONSTRAINT "EarnProduct_units_chk" CHECK (
  "unitsSold" >= 0
  AND ("totalUnits" IS NULL OR ("totalUnits" > 0 AND "unitsSold" <= "totalUnits"))
  AND ("kind" = 'REAL_ESTATE' OR ("totalUnits" IS NULL AND "unitsSold" = 0))
);
ALTER TABLE "EarnPosition" ADD CONSTRAINT "EarnPosition_units_chk" CHECK (
  "units" IS NULL OR ("units" > 0 AND "kind" = 'REAL_ESTATE')
);
