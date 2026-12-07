import { beforeEach, describe, expect, it } from "vitest";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { listBankDetails, listBankOptions, saveBankDetail } from "@/lib/transfers/bank-details";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let normal: string;
const detail = (extra = {}) => ({
  country: "DE", recipientName: "Primestone GmbH", recipientAddress: "Hauptstrasse 1, Berlin", accountNumber: "DE00 1234",
  routingNumber: "BIC TESTDEFF", bankName: "Test Bank", enabled: true, ...extra,
});
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  normal = (await createUser()).user.id;
});

describe("saveBankDetail", () => {
  it("creates, then updates the same country, and audits both", async () => {
    await saveBankDetail(db, { actorId: admin, ...detail() });
    await saveBankDetail(db, { actorId: admin, ...detail({ bankName: "Other Bank" }) });
    const rows = await listBankDetails(db, admin);
    expect(rows).toHaveLength(1);
    expect(rows[0].bankName).toBe("Other Bank");
    const audits = await db.auditLog.findMany({ where: { action: "bank_detail.save" }, orderBy: { createdAt: "asc" } });
    expect(audits.map((a) => (a.meta as { created: boolean }).created)).toEqual([true, false]);
    expect(JSON.stringify(audits.map((a) => a.meta))).not.toContain("DE00 1234");
  });
  it("refuses an unknown country, a blank field and a too long field", async () => {
    await expect(saveBankDetail(db, { actorId: admin, ...detail({ country: "ZZ" }) })).rejects.toThrow(ValidationError);
    await expect(saveBankDetail(db, { actorId: admin, ...detail({ bankName: "  " }) })).rejects.toThrow("Bank name is required");
    await expect(saveBankDetail(db, { actorId: admin, ...detail({ accountNumber: "x".repeat(201) }) })).rejects.toThrow("too long");
  });
  it("refuses a normal user", async () => {
    await expect(saveBankDetail(db, { actorId: normal, ...detail() })).rejects.toThrow(NotAdminError);
    expect(await db.bankDetail.count()).toBe(0);
  });
});

describe("listBankOptions", () => {
  it("lists enabled entries only, with the country name, sorted by name", async () => {
    await saveBankDetail(db, { actorId: admin, ...detail({ country: "GB" }) });
    await saveBankDetail(db, { actorId: admin, ...detail({ country: "DE" }) });
    await saveBankDetail(db, { actorId: admin, ...detail({ country: "FR", enabled: false }) });
    const options = await listBankOptions(db);
    expect(options.map((o) => o.country)).toEqual(["DE", "GB"]);
    expect(options[0]).toMatchObject({ countryName: "Germany", accountNumber: "DE00 1234" });
  });
});
