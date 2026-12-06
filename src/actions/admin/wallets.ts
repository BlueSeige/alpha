"use server";

import { prisma } from "@/lib/db";
import { oneOf, text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { clearUserAddress } from "@/lib/admin/wallets";
import { ValidationError } from "@/lib/ledger/errors";
import { setDepositAddress } from "@/lib/wallets/deposit-address";

const MODES = ["REAL", "DEMO"] as const;

export async function saveAddressAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const mode = oneOf(text(fd, "mode"), MODES);
    if (!mode) throw new ValidationError("Choose the real or the demo account");
    await setDepositAddress(prisma, {
      actorId: admin.id,
      symbol: text(fd, "symbol"),
      network: text(fd, "network"),
      mode,
      userId: text(fd, "userId") || null,
      address: text(fd, "address").trim(),
      enabled: text(fd, "enabled") === "on",
    });
    return "Address saved";
  });
}

export async function clearAddressAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const mode = oneOf(text(fd, "mode"), MODES);
    if (!mode) throw new ValidationError("Choose the real or the demo account");
    await clearUserAddress(prisma, { actorId: admin.id, userId: text(fd, "userId"), symbol: text(fd, "symbol"), network: text(fd, "network"), mode });
    return "Override removed. The global address applies again.";
  });
}
