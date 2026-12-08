"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { getAccountMode } from "@/lib/mode-server";
import { addToVault, removeFromVault } from "@/lib/vaults";
import { runUserAction } from "@/lib/user-action";

/** The user comes from the session and the mode from the active account cookie, never from the form. */
export async function addToVaultAction(fd: FormData) {
  return runUserAction(async (user) => {
    const symbol = text(fd, "symbol").trim().toUpperCase();
    const result = await addToVault(prisma, {
      userId: user.id, mode: await getAccountMode(), symbol, amount: text(fd, "amount"), idempotencyKey: keyOf(fd) ?? "",
    });
    return result.replayed ? "This transfer was already made." : `${symbol} moved to cold storage.`;
  });
}

export async function removeFromVaultAction(fd: FormData) {
  return runUserAction(async (user) => {
    const symbol = text(fd, "symbol").trim().toUpperCase();
    const result = await removeFromVault(prisma, {
      userId: user.id, mode: await getAccountMode(), symbol, amount: text(fd, "amount"), idempotencyKey: keyOf(fd) ?? "",
    });
    return result.replayed ? "This transfer was already made." : `${symbol} moved to your wallet.`;
  });
}
