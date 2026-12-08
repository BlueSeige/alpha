import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";
import { NETWORKS, type NetworkCode } from "@/lib/wallets/networks";

export const MAX_CONNECTED_WALLETS = 5;
const LABEL_MAX = 40;
const TX = { maxWait: 10_000, timeout: 20_000 };
const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

export type ConnectedWalletRow = { id: string; label: string; network: NetworkCode; address: string; createdAt: Date };

const toRow = (row: { id: string; label: string; network: string; address: string; createdAt: Date }): ConnectedWalletRow => ({
  id: row.id, label: row.label, network: row.network as NetworkCode, address: row.address, createdAt: row.createdAt,
});

const isNetwork = (value: string): value is NetworkCode => Object.prototype.hasOwnProperty.call(NETWORKS, value);

/** Watch-only: only a label, a network and a public address are stored. No key, phrase or signature is ever asked for. */
export async function addConnectedWallet(
  db: PrismaClient,
  input: { userId: string; label: string; network: string; address: string },
): Promise<ConnectedWalletRow> {
  const label = input.label.trim();
  if (!label) throw new ValidationError("Give the wallet a name");
  if (label.length > LABEL_MAX) throw new ValidationError(`The name is too long (maximum ${LABEL_MAX} characters)`);
  if (!isNetwork(input.network)) throw new ValidationError("Choose a network");
  const rules = NETWORKS[input.network];
  const address = input.address.trim();
  if (!rules.validate(address)) throw new ValidationError(`That is not a valid ${rules.label} address`);
  try {
    return await db.$transaction(async (tx) => {
      // One user's adds run one at a time, so two simultaneous adds cannot pass the limit together.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`wallets:${input.userId}`}, 0))`;
      if ((await tx.connectedWallet.count({ where: { userId: input.userId } })) >= MAX_CONNECTED_WALLETS) {
        throw new ValidationError(`You can connect at most ${MAX_CONNECTED_WALLETS} wallets. Remove one first`);
      }
      const row = await tx.connectedWallet.create({ data: { userId: input.userId, label, network: input.network, address } });
      await writeAudit(tx, {
        actorId: input.userId, action: "wallet.connect", targetType: "ConnectedWallet", targetId: row.id, userId: input.userId,
        meta: { network: input.network, address },
      });
      return toRow(row);
    }, TX);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError("This wallet is already connected");
    throw error;
  }
}

/** Scoped to the owner: another user's id removes nothing. */
export async function removeConnectedWallet(db: PrismaClient, input: { userId: string; id: string }): Promise<void> {
  await db.$transaction(async (tx) => {
    const row = await tx.connectedWallet.findFirst({ where: { id: input.id, userId: input.userId } });
    const removed = row ? await tx.connectedWallet.deleteMany({ where: { id: row.id, userId: input.userId } }) : { count: 0 };
    if (!row || removed.count === 0) throw new NotFoundError("Unknown wallet");
    await writeAudit(tx, {
      actorId: input.userId, action: "wallet.disconnect", targetType: "ConnectedWallet", targetId: row.id, userId: input.userId,
      meta: { network: row.network, address: row.address },
    });
  }, TX);
}

export async function listMyConnectedWallets(db: Db, userId: string): Promise<ConnectedWalletRow[]> {
  const rows = await db.connectedWallet.findMany({ where: { userId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  return rows.map(toRow);
}

/** Admin, read-only. */
export async function listConnectedWallets(db: PrismaClient, actorId: string, userId: string): Promise<ConnectedWalletRow[]> {
  await assertAdmin(db, actorId);
  return listMyConnectedWallets(db, userId);
}
