import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { TransferKind, TransferMethod, TransferStatus } from "@/generated/prisma/enums";
import { NotFoundError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

export type QueueRow = {
  id: string;
  reference: string;
  createdAt: Date;
  userId: string;
  userName: string;
  userEmail: string;
  method: TransferMethod;
  provider: string | null;
  symbol: string;
  network: string | null;
  address: string | null;
  bankCountry: string | null;
  bankDetails: string | null;
  amount: string;
  creditedAmount: string | null;
  usdValue: string;
  status: TransferStatus;
  declineReason: string | null;
  decidedAt: Date | null;
  hasProof: boolean;
};

const include = {
  asset: true,
  user: { select: { id: true, name: true, email: true } },
  proof: { select: { transferId: true } },
} satisfies Prisma.TransferInclude;

function toRow(row: Prisma.TransferGetPayload<{ include: typeof include }>): QueueRow {
  return {
    id: row.id, reference: row.reference, createdAt: row.createdAt,
    userId: row.user.id, userName: row.user.name, userEmail: row.user.email,
    method: row.method, provider: row.provider, symbol: row.asset.symbol, network: row.network, address: row.address,
    bankCountry: row.bankCountry, bankDetails: row.bankDetails,
    amount: row.amount.toFixed(), creditedAmount: row.creditedAmount?.toFixed() ?? null, usdValue: row.usdValue.toFixed(),
    status: row.status, declineReason: row.declineReason, decidedAt: row.decidedAt, hasProof: row.proof !== null,
  };
}

export async function listQueue(db: PrismaClient, actorId: string, kind: TransferKind): Promise<{ pending: QueueRow[]; decided: QueueRow[] }> {
  await assertAdmin(db, actorId);
  const [pending, decided] = await Promise.all([
    db.transfer.findMany({ where: { kind, status: "PENDING" }, include, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 200 }),
    db.transfer.findMany({ where: { kind, status: { not: "PENDING" } }, include, orderBy: [{ decidedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { pending: pending.map(toRow), decided: decided.map(toRow) };
}

export async function pendingCounts(db: PrismaClient, actorId: string): Promise<{ deposits: number; withdrawals: number }> {
  await assertAdmin(db, actorId);
  const groups = await db.transfer.groupBy({ by: ["kind"], where: { status: "PENDING" }, _count: { _all: true } });
  const count = (kind: TransferKind) => groups.find((g) => g.kind === kind)?._count._all ?? 0;
  return { deposits: count("DEPOSIT"), withdrawals: count("WITHDRAWAL") };
}

/** The owner or an admin. Every refusal is the same "Unknown transfer", so a stranger learns nothing about which ids exist. */
export async function readProof(db: Db, viewerId: string, transferId: string) {
  const viewer = await db.user.findUnique({ where: { id: viewerId }, select: { id: true, role: true } });
  const row = viewer
    ? await db.transferProof.findUnique({ where: { transferId }, include: { transfer: { select: { userId: true } } } })
    : null;
  if (!viewer || !row || (row.transfer.userId !== viewer.id && viewer.role !== "ADMIN")) throw new NotFoundError("Unknown transfer");
  return { name: row.name, contentType: row.contentType, size: row.size, data: row.data };
}
