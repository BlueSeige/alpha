import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { EarnKind } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { artKeysFor, imageIdOf, isArtKey } from "@/lib/earn/art";
import { checkEarnImage, type EarnImageInput } from "@/lib/earn/images";
import { CYCLES, EARN_KINDS, type EarnKindName } from "@/lib/earn/labels";
import { toPositionRow, toProductRow, type PositionRow, type ProductRow } from "@/lib/earn/queries";
import { closeInTx } from "@/lib/earn/settle";
import { dec, parseAmount, requirePositive, ZERO } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { requireReason } from "@/lib/ledger/admin";
import { assertAdmin } from "@/lib/ledger/guard";

const TX = { maxWait: 10_000, timeout: 20_000 };
export const EARN_LIMITS = { nameMax: 60, descriptionMax: 400, textMax: 80, termMaxDays: 3650, listMax: 200 } as const;

export type EarnAssetOption = { symbol: string; name: string };

/** Products (all kinds, or one) with how many positions each has, plus the assets a product may use. */
export async function listEarnProducts(db: PrismaClient, actorId: string, kind?: EarnKind): Promise<{ products: (ProductRow & { activePositions: number; positions: number })[]; assets: EarnAssetOption[] }> {
  await assertAdmin(db, actorId);
  const [rows, active, all, assets] = await Promise.all([
    db.earnProduct.findMany({ where: kind ? { kind } : {}, orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], include: { asset: true } }),
    db.earnPosition.groupBy({ by: ["productId"], where: { status: "ACTIVE" }, _count: { _all: true } }),
    db.earnPosition.groupBy({ by: ["productId"], _count: { _all: true } }),
    db.asset.findMany({
      where: { enabled: true, OR: [{ kind: "CRYPTO" }, { symbol: "USD" }] },
      orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }], select: { symbol: true, name: true },
    }),
  ]);
  const activeBy = new Map(active.map((row) => [row.productId, row._count._all]));
  const allBy = new Map(all.map((row) => [row.productId, row._count._all]));
  return {
    products: rows.map((row) => ({ ...toProductRow(row), activePositions: activeBy.get(row.id) ?? 0, positions: allBy.get(row.id) ?? 0 })),
    assets,
  };
}

export type SaveEarnProductInput = {
  actorId: string;
  /** Present when editing; the kind of an existing product never changes. */
  id?: string;
  kind: string;
  name: string;
  description: string;
  assetSymbol: string;
  roiPct: string;
  termDays: string;
  cycle: string;
  minAmount: string;
  maxAmount: string;
  enabled: boolean;
  sortOrder: string;
  hashrateGhsPerUnit?: string;
  strategy?: string;
  location?: string;
  /** REAL_ESTATE only: the shares on offer (one share costs the minimum). */
  totalUnits?: string;
  /** The picture of an expert or a real-estate project (a key from `lib/earn/art`); empty = picked automatically. */
  imageKey?: string;
  /** A picture the administrator uploaded (experts and real-estate projects only). It wins over `imageKey` and replaces the product's earlier upload. */
  image?: EarnImageInput | null;
  /** Remove the product's uploaded picture (the built-in art shows again). Ignored when `image` is given. */
  removeImage?: boolean;
  /** COPY only. */
  profile?: { handle: string; followers: string; winRatePct: string; profitSharePct: string; wins: string; losses: string; trades: string };
};

function wholeNumber(raw: string, label: string, min: number, max: number): number {
  const value = raw.trim();
  if (!/^\d{1,9}$/.test(value) || Number(value) < min || Number(value) > max) throw new ValidationError(`${label} must be a whole number from ${min} to ${max}`);
  return Number(value);
}

function percent(raw: string, label: string, min: number, max: number): Prisma.Decimal {
  const value = raw.trim();
  if (!/^\d{1,4}(\.\d{1,4})?$/.test(value)) throw new ValidationError(`${label} must be a number with at most 4 decimal places`);
  const parsed = dec(value);
  if (parsed.lt(min) || parsed.gt(max)) throw new ValidationError(`${label} must be from ${min} to ${max}`);
  return parsed;
}

function optionalText(raw: string | undefined, label: string): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (value.length > EARN_LIMITS.textMax) throw new ValidationError(`${label} is too long (maximum ${EARN_LIMITS.textMax} characters)`);
  return value;
}

/**
 * Creates or edits a product. Editing never touches an open position: each position holds its own copy of the ROI and the term.
 * Stake and Mining use an enabled crypto asset; Real Estate and Copy use USD.
 */
export async function saveEarnProduct(db: PrismaClient, input: SaveEarnProductInput): Promise<{ id: string }> {
  await assertAdmin(db, input.actorId);
  const kind = EARN_KINDS.find((k) => k === input.kind.trim()) as EarnKindName | undefined;
  if (!kind) throw new ValidationError("Choose a product type");
  const name = input.name.trim();
  if (!name) throw new ValidationError("A name is required");
  if (name.length > EARN_LIMITS.nameMax) throw new ValidationError(`The name is too long (maximum ${EARN_LIMITS.nameMax} characters)`);
  const description = input.description.trim();
  if (description.length > EARN_LIMITS.descriptionMax) throw new ValidationError(`The description is too long (maximum ${EARN_LIMITS.descriptionMax} characters)`);
  const cycle = CYCLES.find((c) => c === input.cycle.trim());
  if (!cycle) throw new ValidationError("Choose a cycle");
  const roiPct = percent(input.roiPct, "The ROI", 0, 1000);
  const termDays = kind === "COPY" ? null : wholeNumber(input.termDays, "The term", 1, EARN_LIMITS.termMaxDays);
  const sortOrder = input.sortOrder.trim() ? wholeNumber(input.sortOrder, "The order", 0, 100_000) : 0;

  const symbol = input.assetSymbol.trim().toUpperCase();
  const asset = await db.asset.findUnique({ where: { symbol } });
  if (!asset || !asset.enabled) throw new ValidationError("Choose an asset");
  const usdKind = kind === "REAL_ESTATE" || kind === "COPY";
  if (usdKind ? asset.symbol !== "USD" : asset.kind !== "CRYPTO") throw new ValidationError(usdKind ? "This type is paid in USD" : "Choose a crypto asset");

  const minAmount = parseAmount(requirePositive(input.minAmount.trim()), asset.scale);
  const maxRaw = input.maxAmount.trim();
  const maxAmount = maxRaw ? parseAmount(requirePositive(maxRaw), asset.scale) : null;
  if (maxAmount && maxAmount.lt(minAmount)) throw new ValidationError("The maximum cannot be below the minimum");

  const hashRaw = (input.hashrateGhsPerUnit ?? "").trim();
  if (hashRaw && kind !== "MINING") throw new ValidationError("Hashrate applies to mining only");
  const hashrate = hashRaw ? requirePositive(hashRaw) : null;
  const strategy = optionalText(input.strategy, "The strategy");
  const location = optionalText(input.location, "The location");
  if ((strategy || location) && kind !== "REAL_ESTATE") throw new ValidationError("Strategy and location apply to real estate only");

  const unitsRaw = (input.totalUnits ?? "").trim();
  if (unitsRaw && kind !== "REAL_ESTATE") throw new ValidationError("Shares apply to real estate only");
  if (kind === "REAL_ESTATE" && !unitsRaw) throw new ValidationError("The number of shares is required");
  const totalUnits = unitsRaw ? wholeNumber(unitsRaw, "The number of shares", 1, 1_000_000) : null;

  const imageRaw = (input.imageKey ?? "").trim();
  if (imageRaw && !artKeysFor(kind).length) throw new ValidationError("Pictures apply to experts and real-estate projects only");
  if (imageRaw && !isArtKey(kind, imageRaw)) throw new ValidationError("Choose one of the available pictures");
  const imageKey = imageRaw || null;
  if (input.image && !artKeysFor(kind).length) throw new ValidationError("Pictures apply to experts and real-estate projects only");
  const upload = input.image ? checkEarnImage(input.image) : null;

  // The profile without the uploaded picture; the picture's id is added inside the transaction.
  let profile: Record<string, Prisma.InputJsonValue> = kind === "REAL_ESTATE" && imageKey ? { imageKey } : {};
  if (kind === "COPY") {
    const p = input.profile;
    if (!p) throw new ValidationError("The expert profile is required");
    const handle = p.handle.trim();
    if (!handle || handle.length > 30) throw new ValidationError("The handle must be 1 to 30 characters");
    profile = {
      handle, followers: wholeNumber(p.followers, "Followers", 0, 100_000_000), winRatePct: Number(percent(p.winRatePct, "Win rate", 0, 100).toFixed()),
      profitSharePct: Number(percent(p.profitSharePct, "Profit share", 0, 100).toFixed()), wins: wholeNumber(p.wins, "Wins", 0, 10_000_000),
      losses: wholeNumber(p.losses, "Losses", 0, 10_000_000), trades: wholeNumber(p.trades, "Trades", 0, 10_000_000),
      ...(imageKey ? { imageKey } : {}),
    };
  } else if (input.profile) {
    throw new ValidationError("An expert profile applies to copy trading only");
  }

  return db.$transaction(async (tx) => {
    let id = input.id;
    let before: Prisma.InputJsonValue | null = null;
    // The uploaded picture: a new upload replaces the old one, a removal drops it, otherwise the current one stays (only if its row still exists).
    let imageId: string | null = null;
    let previousImageId: string | null = null;
    if (id) {
      const existing = await tx.earnProduct.findUnique({ where: { id }, include: { asset: true } });
      if (!existing) throw new NotFoundError("Unknown product");
      if (existing.kind !== kind) throw new ValidationError("The type of a product cannot be changed");
      previousImageId = imageIdOf(existing.profile);
      if (previousImageId && !upload && !input.removeImage && artKeysFor(kind).length && (await tx.earnImage.findUnique({ where: { id: previousImageId }, select: { id: true } }))) imageId = previousImageId;
      if (totalUnits !== null && totalUnits < existing.unitsSold) throw new ValidationError(`${existing.unitsSold} shares are already sold, so the total cannot be lower`);
      before = {
        name: existing.name, asset: existing.asset.symbol, roiPct: existing.roiPct.toFixed(), termDays: existing.termDays, cycle: existing.cycle,
        minAmount: existing.minAmount.toFixed(), maxAmount: existing.maxAmount?.toFixed() ?? null, enabled: existing.enabled, totalUnits: existing.totalUnits,
      };
    }
    if (upload) {
      imageId = (await tx.earnImage.create({ data: { contentType: upload.contentType, bytes: upload.data, sizeBytes: upload.size, uploadedBy: input.actorId }, select: { id: true } })).id;
    }
    const profileJson: Prisma.InputJsonValue | typeof Prisma.DbNull = imageId ? { ...profile, imageId } : Object.keys(profile).length ? profile : Prisma.DbNull;
    const data = {
      name, description, assetId: asset.id, roiPct, termDays, cycle, minAmount, maxAmount, enabled: input.enabled, sortOrder,
      hashrateGhsPerUnit: hashrate, strategy, location, profile: profileJson, totalUnits,
    };
    if (id) {
      await tx.earnProduct.update({ where: { id }, data });
    } else {
      id = (await tx.earnProduct.create({ data: { ...data, kind } })).id;
    }
    // Link the kept or new picture to the product and delete every other picture it had, so replacing or removing leaves no old row behind.
    if (imageId) await tx.earnImage.update({ where: { id: imageId }, data: { productId: id } });
    const removed = (await tx.earnImage.deleteMany({ where: { productId: id, ...(imageId ? { id: { not: imageId } } : {}) } })).count;
    if (upload || removed > 0 || (previousImageId && !imageId)) {
      await writeAudit(tx, {
        actorId: input.actorId, action: "earn.image", targetType: "EarnProduct", targetId: id,
        meta: { op: upload ? (previousImageId ? "replace" : "upload") : "remove", kind, imageId, previousImageId, contentType: upload?.contentType ?? null, sizeBytes: upload?.size ?? null, removed },
      });
    }
    await writeAudit(tx, {
      actorId: input.actorId, action: "earn.product_save", targetType: "EarnProduct", targetId: id,
      meta: {
        created: !input.id, kind, from: before,
        to: {
          name, asset: asset.symbol, roiPct: roiPct.toFixed(), termDays, cycle, minAmount: minAmount.toFixed(), maxAmount: maxAmount?.toFixed() ?? null, enabled: input.enabled, totalUnits,
        },
      },
    });
    return { id };
  }, TX);
}

export type AdminPositionRow = PositionRow & { userId: string; userName: string; userEmail: string; mode: "REAL" | "DEMO" };

/** Positions of every user, newest first, optionally of one kind and status, or matching a user's name, email or a reference. */
export async function listEarnPositions(
  db: PrismaClient,
  actorId: string,
  opts: { kind?: EarnKind; status?: "ACTIVE" | "CLOSED"; search?: string; take?: number } = {},
): Promise<AdminPositionRow[]> {
  await assertAdmin(db, actorId);
  const search = (opts.search ?? "").trim();
  const rows = await db.earnPosition.findMany({
    where: {
      ...(opts.kind ? { kind: opts.kind } : {}),
      ...(opts.status ? { status: opts.status } : {}),
      ...(search
        ? { OR: [{ reference: { contains: search, mode: "insensitive" as const } }, { user: { email: { contains: search, mode: "insensitive" as const } } }, { user: { name: { contains: search, mode: "insensitive" as const } } }] }
        : {}),
    },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: Math.min(opts.take ?? EARN_LIMITS.listMax, EARN_LIMITS.listMax),
    include: { asset: true, product: true, user: { select: { name: true, email: true } }, account: { select: { mode: true } } },
  });
  const now = new Date();
  return rows.map((row) => ({ ...toPositionRow(row, now), userId: row.userId, userName: row.user.name, userEmail: row.user.email, mode: row.account.mode }));
}

/**
 * Closes an ACTIVE position at once and returns the principal only (no return). Needed because a demo account with anything LOCKED
 * cannot be reset. Atomic claim, notification and audit in one transaction.
 */
export async function closePositionEarly(db: PrismaClient, input: { actorId: string; positionId: string; reason: string; now?: Date }): Promise<{ userId: string }> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  const now = input.now ?? new Date();
  return db.$transaction(async (tx) => {
    const position = await tx.earnPosition.findUnique({ where: { id: input.positionId }, include: { asset: true, product: true } });
    if (!position) throw new NotFoundError("Unknown position");
    await closeInTx(tx, position, { payout: dec(position.principal), pnl: ZERO, closedBy: input.actorId, reason: `Closed early by an administrator: ${reason}`, at: now });
    await tx.notification.create({
      data: {
        userId: position.userId,
        title: `Your ${position.product.name} position was closed by an administrator`,
        body: `${position.reference}: your ${dec(position.principal).toFixed()} ${position.asset.symbol} was returned to your available balance without a return. Reason: ${reason}`,
        popup: false,
        createdBy: input.actorId,
      },
    });
    await writeAudit(tx, {
      actorId: input.actorId, action: "earn.close_early", targetType: "EarnPosition", targetId: position.id, userId: position.userId,
      meta: { reason, reference: position.reference, principal: dec(position.principal).toFixed(), asset: position.asset.symbol },
    });
    return { userId: position.userId };
  }, TX);
}
