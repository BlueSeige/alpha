import { beforeEach, describe, expect, it } from "vitest";
import { seedCatalog } from "@/lib/catalog-seed";
import { setAssetPrice } from "@/lib/catalog";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

beforeEach(resetDb);

describe("seedCatalog", () => {
  it("loads every reference asset and is idempotent", async () => {
    expect(await seedCatalog(db)).toBe(168);
    await seedCatalog(db);
    expect(await db.asset.count()).toBe(168);
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } })).priceSource).toBe("SEED");
  });

  it("never overwrites a price an admin has set", async () => {
    const admin = (await createUser("ADMIN")).user.id;
    await seedCatalog(db);
    await setAssetPrice(db, { actorId: admin, symbol: "BTC", priceUsd: "99999.5" });
    await seedCatalog(db);
    const btc = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(btc.priceUsd.toFixed()).toBe("99999.5");
    expect(btc.priceSource).toBe("MANUAL");
  });
});

describe("setAssetPrice", () => {
  it("is admin only, positive only, known assets only, and audited", async () => {
    const admin = (await createUser("ADMIN")).user.id;
    const normal = (await createUser()).user.id;
    await seedCatalog(db);

    await expect(setAssetPrice(db, { actorId: normal, symbol: "BTC", priceUsd: "1" })).rejects.toThrow(NotAdminError);
    await expect(setAssetPrice(db, { actorId: admin, symbol: "BTC", priceUsd: "0" })).rejects.toThrow(ValidationError);
    await expect(setAssetPrice(db, { actorId: admin, symbol: "NOPE", priceUsd: "1" })).rejects.toThrow(NotFoundError);
    expect(await db.auditLog.count()).toBe(0);

    await setAssetPrice(db, { actorId: admin, symbol: "BTC", priceUsd: "50000" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "asset.price_set" } });
    expect(audit.meta).toMatchObject({ symbol: "BTC", from: "45262.209", to: "50000" });
  });
});
