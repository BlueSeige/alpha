import { z } from "zod";
import type { BankDetail, PrismaClient } from "@/generated/prisma/client";
import { parseOrThrow } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { COUNTRIES, isCountryCode } from "@/lib/countries";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

const field = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(200, `${label} is too long (maximum 200 characters)`);

const schema = z.object({
  country: z.string().refine(isCountryCode, "Choose a country"),
  recipientName: field("Recipient name"),
  recipientAddress: field("Recipient address"),
  accountNumber: field("Account number"),
  routingNumber: field("Routing number"),
  bankName: field("Bank name"),
  enabled: z.boolean(),
});

export type BankDetailInput = z.input<typeof schema>;

/** Admin only. One entry per country: saving an existing country updates it. Account numbers are not written to the audit log. */
export async function saveBankDetail(db: PrismaClient, input: BankDetailInput & { actorId: string }): Promise<BankDetail> {
  await assertAdmin(db, input.actorId);
  const { actorId, ...raw } = input;
  const data = parseOrThrow(schema, raw);
  return db.$transaction(async (tx) => {
    const before = await tx.bankDetail.findUnique({ where: { country: data.country } });
    const row = await tx.bankDetail.upsert({ where: { country: data.country }, create: data, update: data });
    await writeAudit(tx, {
      actorId,
      action: "bank_detail.save",
      targetType: "BankDetail",
      targetId: row.id,
      meta: { country: data.country, enabled: data.enabled, created: !before },
    });
    return row;
  });
}

export async function listBankDetails(db: PrismaClient, actorId: string): Promise<BankDetail[]> {
  await assertAdmin(db, actorId);
  return db.bankDetail.findMany({ orderBy: { country: "asc" } });
}

export type BankOption = {
  country: string;
  countryName: string;
  recipientName: string;
  recipientAddress: string;
  accountNumber: string;
  routingNumber: string;
  bankName: string;
};

/** What a depositing user sees: enabled entries only. */
export async function listBankOptions(db: Db): Promise<BankOption[]> {
  const rows = await db.bankDetail.findMany({ where: { enabled: true } });
  const nameOf = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  return rows
    .map((r) => ({
      country: r.country,
      countryName: nameOf.get(r.country) ?? r.country,
      recipientName: r.recipientName,
      recipientAddress: r.recipientAddress,
      accountNumber: r.accountNumber,
      routingNumber: r.routingNumber,
      bankName: r.bankName,
    }))
    .sort((a, b) => a.countryName.localeCompare(b.countryName, "en"));
}
