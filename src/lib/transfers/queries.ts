import type { AssetKind, TransferKind, TransferMethod, TransferStatus } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import type { Db } from "@/lib/ledger/types";
import { listBankOptions, type BankOption } from "@/lib/transfers/bank-details";
import { listDepositOptions, resolveDepositAddress } from "@/lib/wallets/deposit-address";
import { ASSET_NETWORKS, NETWORKS, type NetworkCode } from "@/lib/wallets/networks";

/** The user's REAL available balance by asset symbol, as decimal strings. Assets never held are absent. */
async function availableBySymbol(db: Db, userId: string): Promise<Map<string, string>> {
  const ids = await ensureTradingAccounts(db, userId);
  const rows = await db.balance.findMany({ where: { accountId: ids.REAL, bucket: "AVAILABLE" }, include: { asset: true } });
  return new Map(rows.map((row) => [row.asset.symbol, row.amount.toFixed()]));
}

export type CryptoChoice = {
  symbol: string;
  name: string;
  network: NetworkCode;
  networkLabel: string;
  address: string;
  priceUsd: string;
  scale: number;
};
export type DepositChoices = { crypto: CryptoChoice[]; banks: BankOption[]; balances: Record<string, string> };

export async function getDepositChoices(db: Db, userId: string): Promise<DepositChoices> {
  const options = await listDepositOptions(db, { userId, mode: "REAL" });
  const assets = await db.asset.findMany({ where: { symbol: { in: [...new Set(options.map((o) => o.symbol))] } } });
  const bySymbol = new Map(assets.map((asset) => [asset.symbol, asset]));
  const crypto: CryptoChoice[] = [];
  for (const option of options) {
    const asset = bySymbol.get(option.symbol);
    const address = await resolveDepositAddress(db, { userId, mode: "REAL", symbol: option.symbol, network: option.network });
    if (!asset || !asset.enabled || !address) continue;
    crypto.push({
      symbol: option.symbol, name: option.name, network: option.network, networkLabel: option.networkLabel,
      address, priceUsd: asset.priceUsd.toFixed(), scale: asset.scale,
    });
  }
  return { crypto, banks: await listBankOptions(db), balances: Object.fromEntries(await availableBySymbol(db, userId)) };
}

export type WithdrawAsset = {
  symbol: string;
  name: string;
  kind: "CRYPTO" | "FIAT";
  networks: { code: NetworkCode; label: string }[];
  available: string;
  priceUsd: string;
  scale: number;
};

/** Crypto assets that have deposit networks, plus every enabled fiat asset. */
export async function getWithdrawChoices(db: Db, userId: string): Promise<WithdrawAsset[]> {
  const balances = await availableBySymbol(db, userId);
  const assets = await db.asset.findMany({
    where: { enabled: true, OR: [{ kind: "FIAT" }, { kind: "CRYPTO", symbol: { in: Object.keys(ASSET_NETWORKS) } }] },
    orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }],
  });
  return assets.map((asset) => ({
    symbol: asset.symbol,
    name: asset.name,
    kind: asset.kind === "FIAT" ? "FIAT" : "CRYPTO",
    networks: (ASSET_NETWORKS[asset.symbol] ?? []).map((code) => ({ code, label: NETWORKS[code].label })),
    available: balances.get(asset.symbol) ?? "0",
    priceUsd: asset.priceUsd.toFixed(),
    scale: asset.scale,
  }));
}

export type TransferRow = {
  id: string;
  reference: string;
  createdAt: Date;
  method: TransferMethod;
  provider: string | null;
  kind: TransferKind;
  symbol: string;
  assetKind: AssetKind;
  amount: string;
  usdValue: string;
  status: TransferStatus;
  declineReason: string | null;
};

const STATUSES: TransferStatus[] = ["PENDING", "COMPLETED", "DECLINED"];

/** The user's latest 100 transfers of one kind. `q` matches the reference or the asset symbol; LIKE wildcards are escaped. */
export async function listTransfers(
  db: Db,
  userId: string,
  kind: TransferKind,
  filter: { q?: string; status?: string } = {},
): Promise<TransferRow[]> {
  const status = STATUSES.find((s) => s === filter.status);
  const q = filter.q?.trim().slice(0, 50);
  const needle = q ? q.replace(/[\\%_]/g, "\\$&") : null;
  const rows = await db.transfer.findMany({
    where: {
      userId,
      kind,
      ...(status ? { status } : {}),
      ...(needle
        ? { OR: [{ reference: { contains: needle, mode: "insensitive" } }, { asset: { symbol: { contains: needle, mode: "insensitive" } } }] }
        : {}),
    },
    include: { asset: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    createdAt: row.createdAt,
    method: row.method,
    provider: row.provider,
    kind: row.kind,
    symbol: row.asset.symbol,
    assetKind: row.asset.kind,
    amount: (row.creditedAmount ?? row.amount).toFixed(),
    usdValue: row.usdValue.toFixed(),
    status: row.status,
    declineReason: row.declineReason,
  }));
}
