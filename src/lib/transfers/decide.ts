import type { Asset, Prisma, PrismaClient, Transfer } from "@/generated/prisma/client";
import type { TransferKind } from "@/generated/prisma/enums";
import { RestrictedError } from "@/lib/admin/errors";
import { assertCanWithdraw } from "@/lib/admin/restrictions";
import { getAccountId } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { post } from "@/lib/ledger/post";
import { LIMITS } from "@/lib/transfers/labels";
import { usdValueOf } from "@/lib/transfers/rules";

type Tx = Prisma.TransactionClient;
type Loaded = Transfer & { asset: Asset };
type Decided = { reference: string };

const TX = { maxWait: 10_000, timeout: 20_000 };

async function load(tx: Tx, id: string, kind: TransferKind): Promise<Loaded> {
  const transfer = await tx.transfer.findUnique({ where: { id }, include: { asset: true } });
  if (!transfer) throw new NotFoundError("Unknown transfer");
  if (transfer.kind !== kind) throw new ValidationError(kind === "DEPOSIT" ? "That is not a deposit" : "That is not a withdrawal");
  return transfer;
}

/**
 * Takes the decision for this transfer. The UPDATE only matches a PENDING row, so of any number of simultaneous or repeated
 * decisions exactly one gets here; the rest fail and their whole transaction (including any ledger posting) rolls back.
 */
async function claim(tx: Tx, transfer: Loaded, actorId: string, data: Prisma.TransferUpdateManyMutationInput): Promise<void> {
  const result = await tx.transfer.updateMany({
    where: { id: transfer.id, status: "PENDING" },
    data: { decidedBy: actorId, decidedAt: new Date(), ...data },
  });
  if (result.count === 0) throw new ValidationError("This transfer has already been decided");
}

const notifyUser = (tx: Tx, transfer: Loaded, actorId: string, title: string, body: string) =>
  tx.notification.create({ data: { userId: transfer.userId, title, body, popup: false, createdBy: actorId } });

export async function confirmDeposit(
  db: PrismaClient,
  input: { actorId: string; transferId: string; receivedAmount: string },
): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "DEPOSIT");
    // Deliberately enforces the maximum but not the $10 minimum: credit what actually arrived, even if it is less than claimed.
    const received = parseAmount(requirePositive(input.receivedAmount), transfer.asset.scale);
    const usd = usdValueOf(received, transfer.asset.priceUsd);
    if (usd.gt(LIMITS.maxDepositUsd)) throw new ValidationError("That is above the maximum deposit of $500,000.00");
    await claim(tx, transfer, input.actorId, { status: "COMPLETED", creditedAmount: received, usdValue: usd });
    const accountId = await getAccountId(tx, transfer.userId, "REAL");
    await post(tx, {
      legs: [{ accountId, symbol: transfer.asset.symbol, bucket: "AVAILABLE", amount: received }],
      type: "DEPOSIT",
      actorId: input.actorId,
      reason: "Deposit confirmed",
      reference: transfer.reference,
      idempotencyKey: `transfer:${transfer.id}:credit`,
    });
    await notifyUser(
      tx, transfer, input.actorId, "Deposit confirmed",
      `Your deposit ${transfer.reference} has been confirmed and ${received.toFixed()} ${transfer.asset.symbol} was added to your account.`,
    );
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.deposit_confirm", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, symbol: transfer.asset.symbol, claimed: transfer.amount.toFixed(), credited: received.toFixed() },
    });
    return { reference: transfer.reference };
  }, TX);
}

export async function declineDeposit(
  db: PrismaClient,
  input: { actorId: string; transferId: string; reason: string },
): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "DEPOSIT");
    await claim(tx, transfer, input.actorId, { status: "DECLINED", declineReason: reason });
    await notifyUser(tx, transfer, input.actorId, "Deposit declined", `Your deposit ${transfer.reference} was declined: ${reason}.`);
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.deposit_decline", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, reason },
    });
    return { reference: transfer.reference };
  }, TX);
}

export async function approveWithdrawal(db: PrismaClient, input: { actorId: string; transferId: string }): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "WITHDRAWAL");
    // The restrictions were checked when the user asked; an admin may have suspended or locked them since. Declining stays allowed.
    try {
      await assertCanWithdraw(tx, transfer.userId);
    } catch (error) {
      if (error instanceof RestrictedError) throw new ValidationError(`${error.message}. Decline it, or lift the restriction first`);
      throw error;
    }
    await claim(tx, transfer, input.actorId, { status: "COMPLETED", usdValue: usdValueOf(transfer.amount, transfer.asset.priceUsd) });
    const accountId = await getAccountId(tx, transfer.userId, "REAL");
    await post(tx, {
      legs: [{ accountId, symbol: transfer.asset.symbol, bucket: "LOCKED", amount: dec(transfer.amount).neg() }],
      type: "WITHDRAWAL",
      actorId: input.actorId,
      reason: "Withdrawal approved",
      reference: transfer.reference,
      idempotencyKey: `transfer:${transfer.id}:settle`,
    });
    await notifyUser(
      tx, transfer, input.actorId, "Withdrawal approved",
      `Your withdrawal ${transfer.reference} of ${transfer.amount.toFixed()} ${transfer.asset.symbol} has been approved.`,
    );
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.withdrawal_approve", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, symbol: transfer.asset.symbol, amount: transfer.amount.toFixed() },
    });
    return { reference: transfer.reference };
  }, TX);
}

export async function declineWithdrawal(
  db: PrismaClient,
  input: { actorId: string; transferId: string; reason: string },
): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "WITHDRAWAL");
    await claim(tx, transfer, input.actorId, { status: "DECLINED", declineReason: reason });
    const accountId = await getAccountId(tx, transfer.userId, "REAL");
    const amount = dec(transfer.amount);
    await post(tx, {
      legs: [
        { accountId, symbol: transfer.asset.symbol, bucket: "AVAILABLE", amount },
        { accountId, symbol: transfer.asset.symbol, bucket: "LOCKED", amount: amount.neg() },
      ],
      type: "RELEASE",
      actorId: input.actorId,
      reason,
      reference: transfer.reference,
      idempotencyKey: `transfer:${transfer.id}:release`,
    });
    await notifyUser(
      tx, transfer, input.actorId, "Withdrawal declined",
      `Your withdrawal ${transfer.reference} was declined: ${reason}. The funds were returned to your available balance.`,
    );
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.withdrawal_decline", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, reason },
    });
    return { reference: transfer.reference };
  }, TX);
}
