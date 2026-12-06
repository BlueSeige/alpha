import type { PrismaClient } from "@/generated/prisma/client";
import type { AccountMode } from "@/generated/prisma/enums";
import { loadUser } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { ASSET_NETWORKS, NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";

export type AddressSlot = {
  symbol: string;
  network: NetworkCode;
  networkLabel: string;
  mode: AccountMode;
  address: string | null;
  enabled: boolean;
  source: "user" | "global" | "none";
};

export async function listAddressSlots(
  db: PrismaClient,
  actorId: string,
  input: { mode: AccountMode; userId?: string },
): Promise<AddressSlot[]> {
  await assertAdmin(db, actorId);
  const rows = await db.depositAddress.findMany({
    where: { mode: input.mode, OR: [{ userId: null }, ...(input.userId ? [{ userId: input.userId }] : [])] },
    include: { asset: true },
  });
  const slots: AddressSlot[] = [];
  for (const [symbol, networks] of Object.entries(ASSET_NETWORKS)) {
    for (const network of networks) {
      const forSlot = rows.filter((r) => r.asset.symbol === symbol && r.network === network);
      const row = forSlot.find((r) => r.userId !== null) ?? forSlot.find((r) => r.userId === null);
      slots.push({
        symbol, network, networkLabel: NETWORKS[network].label, mode: input.mode,
        address: row?.address ?? null,
        enabled: row?.enabled ?? false,
        source: row ? (row.userId ? "user" : "global") : "none",
      });
    }
  }
  return slots.sort((a, b) => `${a.symbol}:${a.network}`.localeCompare(`${b.symbol}:${b.network}`));
}

export async function clearUserAddress(
  db: PrismaClient,
  input: { actorId: string; userId: string; symbol: string; network: string; mode: AccountMode },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  if (!isAllowedPair(input.symbol, input.network)) throw new ValidationError("That asset and network are not supported for deposits");
  await db.$transaction(async (tx) => {
    await loadUser(tx, input.userId);
    const asset = await getAsset(tx, input.symbol);
    const row = await tx.depositAddress.findFirst({
      where: { assetId: asset.id, network: input.network, mode: input.mode, userId: input.userId },
    });
    if (!row) throw new ValidationError("This user has no address override to clear");
    await tx.depositAddress.delete({ where: { id: row.id } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "deposit_address.clear",
      targetType: "DepositAddress",
      targetId: row.id,
      userId: input.userId,
      meta: { symbol: input.symbol, network: input.network, mode: input.mode, from: row.address },
    });
  });
}
