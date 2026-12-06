import { Prisma, type PrismaClient, type Transfer } from "@/generated/prisma/client";
import type { AccountMode } from "@/generated/prisma/enums";
import { getAsset } from "@/lib/catalog";
import { parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";
import { checkProof, type ProofInput } from "@/lib/transfers/proof";
import { isMethod, isProvider } from "@/lib/transfers/labels";
import { assertDepositWithinLimits, newReference, usdValueOf } from "@/lib/transfers/rules";
import { resolveDepositAddress } from "@/lib/wallets/deposit-address";
import { NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";

export type RequestResult = { transfer: Transfer; replayed: boolean };

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

function assertReal(mode: AccountMode): void {
  if (mode !== "REAL") throw new ValidationError("Switch to your real account to deposit or withdraw");
}

function requireKey(key: string | null | undefined): string {
  const trimmed = key?.trim();
  if (!trimmed || trimmed.length > 100) throw new ValidationError("Missing request key. Reload the page and try again");
  return trimmed;
}

/** A key replays only its own user's request. */
async function findReplay(db: Db, userId: string, key: string): Promise<Transfer | null> {
  const existing = await db.transfer.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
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
  const replay = await findReplay(db, input.userId, key);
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
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { transfer: winner, replayed: true };
    }
    throw error;
  }
}
