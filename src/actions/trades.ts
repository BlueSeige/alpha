"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { getFeed } from "@/lib/markets/feed";
import { getAccountMode } from "@/lib/mode-server";
import { DIRECTION_LABEL } from "@/lib/trades/labels";
import { openTrade } from "@/lib/trades/open";
import { toggleWatch } from "@/lib/trades/queries";
import { closeTradeByUser } from "@/lib/trades/settle";
import { convert } from "@/lib/trades/swap";
import { runUserAction } from "@/lib/user-action";

const optional = (fd: FormData, key: string) => text(fd, key).trim() || undefined;

/** The user comes from the session and the mode from the active account cookie; a `userId` or `mode` field is ignored. */
export async function openTradeAction(fd: FormData) {
  return runUserAction(async (user) => {
    const targets = text(fd, "useTargets") === "on";
    const { trade, replayed } = await openTrade(prisma, getFeed(), {
      userId: user.id,
      mode: await getAccountMode(),
      symbol: text(fd, "symbol"),
      direction: text(fd, "direction"),
      stake: text(fd, "stake").trim(),
      leverage: text(fd, "leverage").trim(),
      durationSeconds: text(fd, "durationSeconds").trim(),
      takeProfit: targets ? optional(fd, "takeProfit") : undefined,
      stopLoss: targets ? optional(fd, "stopLoss") : undefined,
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed
      ? `Trade ${trade.reference} was already opened.`
      : `${DIRECTION_LABEL[trade.direction]} trade ${trade.reference} opened at ${trade.entryPrice.toFixed()} USD.`;
  });
}

export async function closeTradeAction(fd: FormData) {
  return runUserAction(async (user) => {
    const trade = await closeTradeByUser(prisma, getFeed(), { userId: user.id, tradeId: text(fd, "tradeId") });
    return `Trade ${trade.reference} closed. Result: ${trade.pnl?.toFixed() ?? "0"} USD.`;
  });
}

export async function convertAction(fd: FormData) {
  return runUserAction(async (user) => {
    const to = text(fd, "to").trim().toUpperCase();
    const { swap, replayed } = await convert(prisma, getFeed(), {
      userId: user.id,
      mode: await getAccountMode(),
      from: text(fd, "from").trim().toUpperCase(),
      to,
      amount: text(fd, "amount").trim(),
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? "This conversion was already made." : `Converted. You received ${swap.toAmount.toFixed()} ${to}.`;
  });
}

export async function toggleWatchAction(fd: FormData) {
  return runUserAction(async (user) => {
    const starred = await toggleWatch(prisma, { userId: user.id, symbol: text(fd, "symbol").trim().toUpperCase() });
    return starred ? "Added to your watchlist" : "Removed from your watchlist";
  });
}
