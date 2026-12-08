"use server";

import { text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { addConnectedWallet, removeConnectedWallet } from "@/lib/wallets/connected";
import { runUserAction } from "@/lib/user-action";

export async function addConnectedWalletAction(fd: FormData) {
  return runUserAction(async (user) => {
    await addConnectedWallet(prisma, { userId: user.id, label: text(fd, "label"), network: text(fd, "network"), address: text(fd, "address") });
    return "Wallet connected (watch-only).";
  });
}

export async function removeConnectedWalletAction(fd: FormData) {
  return runUserAction(async (user) => {
    await removeConnectedWallet(prisma, { userId: user.id, id: text(fd, "id") });
    return "Wallet removed.";
  });
}
