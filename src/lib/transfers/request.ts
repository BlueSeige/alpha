import { Prisma, type PrismaClient, type Transfer } from "@/generated/prisma/client";
import type { AccountMode, TransferKind } from "@/generated/prisma/enums";
import { ensureTradingAccounts, getAccountId } from "@/lib/accounts";
import { assertCanWithdraw } from "@/lib/admin/restrictions";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { checkProof, type ProofInput } from "@/lib/transfers/proof";
import { consumeWithdrawalCode } from "@/lib/transfers/codes";
import { BANK_DETAILS_MAX, BANK_DETAILS_MIN, isMethod, isProvider } from "@/lib/transfers/labels";
import { assertDepositWithinLimits, assertWithdrawalWithinLimits, newReference, usdValueOf } from "@/lib/transfers/rules";
import { resolveDepositAddress } from "@/lib/wallets/deposit-address";
import { NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";

export type RequestResult = { transfer: Transfer; replayed: boolean };

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

function assertReal(mode: AccountMode): void {
  if (mode !== "REAL") throw new ValidationError("Switch to your real account to deposit or withdraw");
}

export function requireKey(key: string | null | undefined): string {
  const trimmed = key?.trim();
  if (!trimmed || trimmed.length > 100) throw new ValidationError("Missing request key. Reload the page and try again");
  return trimmed;
}

/** A key replays only its own user's request, and only a request of the same kind. */
async function findReplay(db: Db, userId: string, key: string, kind: TransferKind): Promise<Transfer | null> {
  const existing = await db.transfer.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId || existing.kind !== kind) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

export type DepositInput = {
  userId: string;
  mode: AccountMode;
  method: string;
  symbol?: string;
  network?: string;
  provider?: string;
  country?: string;
  amount: string;
  proof: ProofInput | null;
  idempotencyKey: string;
};

type Target = { symbol: string; network: string | null; address: string | null; bankCountry: string | null; provider: string | null };

/** Where the user is told to send the money, resolved on the server so the form cannot choose it. */
async function resolveTarget(db: Db, input: DepositInput): Promise<Target> {
  if (input.method === "BANK") {
    const bank = await db.bankDetail.findUnique({ where: { country: input.country ?? "" } });
    if (!bank || !bank.enabled) throw new ValidationError("Bank transfer is not available for that country");
    return { symbol: "USD", network: null, address: null, bankCountry: bank.country, provider: null };
  }
  const symbol = input.symbol ?? "";
  const network = input.network ?? "";
  if (!isAllowedPair(symbol, network)) throw new ValidationError("Choose a token and network");
  const provider = input.method === "BUY_CRYPTO" ? (input.provider ?? "") : null;
  if (provider !== null && !isProvider(provider)) throw new ValidationError("Choose a funding method");
  const address = await resolveDepositAddress(db, { userId: input.userId, mode: "REAL", symbol, network });
  if (!address) throw new ValidationError(`${symbol} deposits on ${NETWORKS[network as NetworkCode].label} are not available yet`);
  return { symbol, network, address, bankCountry: null, provider };
}

/**
 * A user says they have sent money. Creates a PENDING transfer with the proof; nothing is credited until an admin confirms.
 * The user comes from the session (never the form) and the destination is looked up here, not taken from the request.
 */
export async function requestDeposit(db: PrismaClient, input: DepositInput): Promise<RequestResult> {
  assertReal(input.mode);
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key, "DEPOSIT");
  if (replay) return { transfer: replay, replayed: true };
  const method = input.method;
  if (!isMethod(method)) throw new ValidationError("Choose a deposit method");
  const proof = checkProof(input.proof);
  const target = await resolveTarget(db, input);
  const asset = await getAsset(db, target.symbol);
  if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  const amount = parseAmount(requirePositive(input.amount), asset.scale);
  const usd = usdValueOf(amount, asset.priceUsd);
  assertDepositWithinLimits(usd);

  try {
    const transfer = await db.$transaction(
      (tx) =>
        tx.transfer.create({
          data: {
            userId: input.userId, kind: "DEPOSIT", method, provider: target.provider,
            assetId: asset.id, network: target.network, address: target.address, bankCountry: target.bankCountry,
            reference: newReference(), amount, usdValue: usd, idempotencyKey: key,
            proof: { create: { name: proof.name, contentType: proof.contentType, size: proof.size, data: proof.data } },
          },
        }),
      { maxWait: 10_000, timeout: 20_000 },
    );
    return { transfer, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its transfer.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key, "DEPOSIT");
      if (winner) return { transfer: winner, replayed: true };
    }
    throw error;
  }
}

export type WithdrawalInput = {
  userId: string;
  mode: AccountMode;
  method: string;
  symbol: string;
  network?: string;
  address?: string;
  bankDetails?: string;
  amount: string;
  /** The single-use withdrawal code the admin prepared for this withdrawal. */
  code: string;
  idempotencyKey: string;
};

/**
 * A user asks to withdraw. The withdrawal code the admin prepared is checked and consumed in the same transaction. In one
 * transaction this creates a PENDING transfer and moves the amount from AVAILABLE to LOCKED
 * (a HOLD). The ledger's no-overdraft rule makes a request that exceeds the available balance fail, so two pending requests
 * can never together lock more than the user has. An admin later approves (the hold is settled) or declines (it is released).
 */
export async function requestWithdrawal(db: PrismaClient, input: WithdrawalInput): Promise<RequestResult> {
  assertReal(input.mode);
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key, "WITHDRAWAL");
  if (replay) return { transfer: replay, replayed: true };
  await assertCanWithdraw(db, input.userId);
  if (input.method !== "CRYPTO" && input.method !== "BANK") throw new ValidationError("Choose crypto or bank transfer");
  const method = input.method;

  const asset = await getAsset(db, input.symbol);
  if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  let network: string | null = null;
  let address: string | null = null;
  let bankDetails: string | null = null;
  if (method === "CRYPTO") {
    const candidate = input.network ?? "";
    if (asset.kind !== "CRYPTO" || !isAllowedPair(asset.symbol, candidate)) throw new ValidationError("Choose an asset and network");
    address = (input.address ?? "").trim();
    const rules = NETWORKS[candidate as NetworkCode];
    if (!rules.validate(address)) throw new ValidationError(`That is not a valid ${rules.label} address`);
    network = candidate;
  } else {
    if (asset.kind !== "FIAT") throw new ValidationError("Choose a currency");
    bankDetails = (input.bankDetails ?? "").trim();
    if (bankDetails.length < BANK_DETAILS_MIN) throw new ValidationError("Enter your full bank details");
    if (bankDetails.length > BANK_DETAILS_MAX) throw new ValidationError(`The bank details are too long (maximum ${BANK_DETAILS_MAX} characters)`);
  }
  const amount = parseAmount(requirePositive(input.amount), asset.scale);
  const usd = usdValueOf(amount, asset.priceUsd);
  assertWithdrawalWithinLimits(usd);

  await ensureTradingAccounts(db, input.userId);
  const accountId = await getAccountId(db, input.userId, "REAL");
  try {
    const transfer = await db.$transaction(
      async (tx) => {
        await consumeWithdrawalCode(tx, { userId: input.userId, code: input.code });
        const row = await tx.transfer.create({
          data: {
            userId: input.userId, kind: "WITHDRAWAL", method, assetId: asset.id, network, address, bankDetails,
            reference: newReference(), amount, usdValue: usd, idempotencyKey: key,
          },
        });
        await post(tx, {
          legs: [
            { accountId, symbol: asset.symbol, bucket: "AVAILABLE", amount: dec(amount).neg() },
            { accountId, symbol: asset.symbol, bucket: "LOCKED", amount },
          ],
          type: "HOLD",
          actorId: input.userId,
          reason: "Withdrawal requested",
          reference: row.reference,
          idempotencyKey: `${key}:hold`,
        });
        return row;
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
    return { transfer, replayed: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key, "WITHDRAWAL");
      if (winner) return { transfer: winner, replayed: true };
    }
    throw error;
  }
}
