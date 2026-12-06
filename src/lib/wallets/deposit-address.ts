import type { DepositAddress, PrismaClient } from "@/generated/prisma/client";
import type { AccountMode } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";
import { NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";

export type SetDepositAddressInput = {
  actorId: string;
  symbol: string;
  network: string;
  mode: AccountMode;
  userId?: string | null;
  address: string;
  enabled?: boolean;
};

/** Admin only. Sets the global address (userId null) or a per-user override for an asset, network and mode. */
export async function setDepositAddress(db: PrismaClient, input: SetDepositAddressInput): Promise<DepositAddress> {
  await assertAdmin(db, input.actorId);
  if (!isAllowedPair(input.symbol, input.network)) {
    throw new ValidationError(`${input.symbol} on ${input.network} is not supported for deposits`);
  }
  const network = input.network as NetworkCode;
  if (!NETWORKS[network].validate(input.address)) {
    throw new ValidationError(`That is not a valid ${NETWORKS[network].label} address`);
  }
  const userId = input.userId ?? null;
  const enabled = input.enabled ?? true;

  return db.$transaction(async (tx) => {
    const asset = await getAsset(tx, input.symbol);
    const existing = await tx.depositAddress.findFirst({
      where: { assetId: asset.id, network, mode: input.mode, userId },
    });
    const row = existing
      ? await tx.depositAddress.update({ where: { id: existing.id }, data: { address: input.address, enabled } })
      : await tx.depositAddress.create({
          data: { assetId: asset.id, network, mode: input.mode, userId, address: input.address, enabled },
        });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "deposit_address.set",
      targetType: "DepositAddress",
      targetId: row.id,
      userId,
      meta: {
        symbol: input.symbol, network, mode: input.mode, enabled,
        from: existing?.address ?? null, to: input.address,
      },
    });
    return row;
  });
}

/** For each asset and network, the user's own row wins over the global row, even when the user's row is disabled. */
async function effectiveRows(db: Db, userId: string, mode: AccountMode, symbol?: string, network?: string) {
  const rows = await db.depositAddress.findMany({
    where: {
      mode,
      OR: [{ userId: null }, { userId }],
      ...(network ? { network } : {}),
      ...(symbol ? { asset: { symbol } } : {}),
    },
    include: { asset: true },
  });
  const chosen = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = `${row.assetId}:${row.network}`;
    const current = chosen.get(key);
    if (!current || (current.userId === null && row.userId !== null)) chosen.set(key, row);
  }
  return [...chosen.values()];
}

export async function resolveDepositAddress(
  db: Db,
  input: { userId: string; mode: AccountMode; symbol: string; network: string },
): Promise<string | null> {
  const [row] = await effectiveRows(db, input.userId, input.mode, input.symbol, input.network);
  return row && row.enabled ? row.address : null;
}

export async function listDepositOptions(
  db: Db,
  input: { userId: string; mode: AccountMode },
): Promise<{ symbol: string; name: string; network: NetworkCode; networkLabel: string }[]> {
  const rows = await effectiveRows(db, input.userId, input.mode);
  return rows
    .filter((row) => row.enabled)
    .map((row) => ({
      symbol: row.asset.symbol,
      name: row.asset.name,
      network: row.network as NetworkCode,
      networkLabel: NETWORKS[row.network as NetworkCode]?.label ?? row.network,
    }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol) || a.network.localeCompare(b.network));
}
