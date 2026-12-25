import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { loadUser, parseOrThrow } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { LANGUAGE_CODES } from "@/lib/settings/labels";
import { serverFieldValidators as v } from "@/lib/validation/auth";

const profileSchema = z.object({ firstName: v.firstName, lastName: v.lastName, country: v.country, phone: v.phone });

/** A user editing their own details. Email, currency and referral attribution are not editable here. */
export async function updateOwnProfile(
  db: PrismaClient,
  input: { userId: string; firstName: string; lastName: string; country: string; phone: string },
): Promise<void> {
  const next = parseOrThrow(profileSchema, input);
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: { ...next, name: `${next.firstName} ${next.lastName}` } });
    await writeAudit(tx, {
      actorId: before.id,
      action: "user.self_update",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: {
        before: { firstName: before.firstName, lastName: before.lastName, country: before.country, phone: before.phone },
        after: next,
      },
    });
  });
}

const preferencesSchema = z.object({
  language: z.enum(LANGUAGE_CODES, { error: "Choose a supported language" }),
  popupNotices: z.boolean(),
  marketingEmails: z.boolean(),
});

/** Stored preferences only. The chosen language is saved but does not translate the interface yet. */
export async function updatePreferences(
  db: PrismaClient,
  input: { userId: string; language: string; popupNotices: boolean; marketingEmails: boolean },
): Promise<void> {
  const next = parseOrThrow(preferencesSchema, input);
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: next });
  });
}
