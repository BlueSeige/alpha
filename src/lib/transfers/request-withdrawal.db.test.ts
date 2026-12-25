import { beforeEach, describe, expect, it } from "vitest";
import { RestrictedError } from "@/lib/admin/errors";
import { restrictUser } from "@/lib/admin/restrictions";
import { adminCredit } from "@/lib/ledger/admin";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { createWithdrawalCode } from "@/lib/transfers/codes";
import { requestDeposit, requestWithdrawal, type WithdrawalInput } from "@/lib/transfers/request";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const BTC_ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const EVM_ADDRESS = "0x" + "d".repeat(40);
const BANK = "Account 12345678, Test Bank, SWIFT TESTGB2L";
const PNG = { name: "slip.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) };
let admin: string;
let userId: string;
let realAccount: string;
let n = 0;

const crypto = (extra: Partial<WithdrawalInput> = {}): WithdrawalInput => ({
  userId, mode: "REAL", method: "CRYPTO", symbol: "BTC", network: "BITCOIN", address: BTC_ADDRESS, amount: "0.5", code: "WD-TEST", idempotencyKey: `w-${++n}`, ...extra,
});
const fund = (symbol: string, amount: string) => adminCredit(db, { actorId: admin, accountId: realAccount, symbol, amount, reason: "setup" });
const balance = async (symbol: string, bucket: "AVAILABLE" | "LOCKED") => {
  const row = await db.balance.findFirst({ where: { accountId: realAccount, bucket, asset: { symbol } } });
  return row?.amount.toFixed() ?? "0";
};

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  realAccount = u.accountIds.REAL;
  await createWithdrawalCode(db, { actorId: admin, code: "WD-TEST" });
});

describe("requestWithdrawal", () => {
  it("creates a pending transfer and locks the funds with a hold carrying the reference", async () => {
    await fund("BTC", "1");
    const { transfer } = await requestWithdrawal(db, crypto());
    expect(transfer).toMatchObject({ kind: "WITHDRAWAL", method: "CRYPTO", status: "PENDING", network: "BITCOIN", address: BTC_ADDRESS });
    expect(transfer.usdValue.toFixed()).toBe("22500");
    expect(await balance("BTC", "AVAILABLE")).toBe("0.5");
    expect(await balance("BTC", "LOCKED")).toBe("0.5");
    const holds = await db.ledgerEntry.findMany({ where: { type: "HOLD" }, orderBy: { legIndex: "asc" } });
    expect(holds.map((h) => [h.bucket, h.amount.toFixed(), h.reference])).toEqual([
      ["AVAILABLE", "-0.5", transfer.reference],
      ["LOCKED", "0.5", transfer.reference],
    ]);
  });

  it("supports a bank withdrawal from a fiat balance", async () => {
    await fund("USD", "200");
    const { transfer } = await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: ` ${BANK} `, amount: "50", code: "WD-TEST", idempotencyKey: "bank" });
    expect(transfer).toMatchObject({ method: "BANK", network: null, address: null, bankDetails: BANK });
    expect(await balance("USD", "AVAILABLE")).toBe("150");
    expect(await balance("USD", "LOCKED")).toBe("50");
  });

  it("refuses a second request that together with the first would exceed the balance, and leaves the first locked", async () => {
    await fund("USD", "100");
    const bank = (code: string): WithdrawalInput => ({ userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: BANK, amount: "60", code, idempotencyKey: `b-${code}` });
    await createWithdrawalCode(db, { actorId: admin, code: "WD-B1" });
    await createWithdrawalCode(db, { actorId: admin, code: "WD-B2" });
    await requestWithdrawal(db, bank("WD-B1"));
    await expect(requestWithdrawal(db, bank("WD-B2"))).rejects.toThrow(InsufficientFundsError);
    expect(await db.transfer.count()).toBe(1);
    expect(await balance("USD", "AVAILABLE")).toBe("40");
    expect(await balance("USD", "LOCKED")).toBe("60");
  });

  it("is refused for a user whose withdrawals are locked or who is suspended, and changes nothing", async () => {
    await fund("BTC", "1");
    await restrictUser(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "review" });
    await expect(requestWithdrawal(db, crypto())).rejects.toThrow(RestrictedError);
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "dispute" });
    await expect(requestWithdrawal(db, crypto())).rejects.toThrow(/suspended: dispute/);
    expect(await db.transfer.count()).toBe(0);
    expect(await balance("BTC", "AVAILABLE")).toBe("1");
    expect(await balance("BTC", "LOCKED")).toBe("0");
  });

  it("refuses bad requests with a clear message, before touching any balance", async () => {
    await fund("BTC", "1");
    await fund("USD", "1000");
    const bank = (extra: Partial<WithdrawalInput>): WithdrawalInput => ({ userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: BANK, amount: "50", code: "WD-TEST", idempotencyKey: `x-${++n}`, ...extra });
    const cases: [string, WithdrawalInput, RegExp][] = [
      ["a demo account", crypto({ mode: "DEMO" }), /real account/],
      ["an unknown method", crypto({ method: "CARD" }), /Choose crypto or bank transfer/],
      ["an address for another network", crypto({ address: EVM_ADDRESS }), /not a valid Bitcoin address/],
      ["a blank address", crypto({ address: "  " }), /not a valid Bitcoin address/],
      ["a network the asset does not have", crypto({ network: "ERC20" }), /Choose an asset and network/],
      ["a fiat asset by crypto", crypto({ symbol: "USD", network: "ERC20" }), /Choose an asset and network/],
      ["a stock", crypto({ symbol: "AAPL", network: "ERC20" }), /Choose an asset and network/],
      ["a crypto asset by bank", bank({ symbol: "BTC" }), /Choose a currency/],
      ["short bank details", bank({ bankDetails: "123" }), /Enter your full bank details/],
      ["long bank details", bank({ bankDetails: "x".repeat(1001) }), /too long/],
      ["below the minimum in USD", crypto({ amount: "0.0001" }), /minimum withdrawal is \$10\.00/],
      ["too many decimals", crypto({ amount: "0.123456789" }), /too many decimal places/],
      ["zero", crypto({ amount: "0" }), /greater than zero/],
      ["an unknown asset", crypto({ symbol: "NOPE" }), /Unknown asset NOPE/],
      ["no withdrawal code", crypto({ code: "  " }), /Enter your withdrawal code/],
      ["an unknown withdrawal code", crypto({ code: "NOPE-9" }), /not valid/],
    ];
    for (const [label, input, message] of cases) await expect(requestWithdrawal(db, input), label).rejects.toThrow(message);
    expect(await db.transfer.count()).toBe(0);
    expect(await db.ledgerEntry.count({ where: { type: "HOLD" } })).toBe(0);
    expect(await balance("BTC", "AVAILABLE")).toBe("1");
  });

  it("is idempotent: one key locks the funds once", async () => {
    await fund("BTC", "1");
    const first = await requestWithdrawal(db, crypto({ idempotencyKey: "same" }));
    const again = await requestWithdrawal(db, crypto({ idempotencyKey: "same" }));
    expect(again).toMatchObject({ replayed: true });
    expect(again.transfer.id).toBe(first.transfer.id);
    expect(await db.ledgerEntry.count({ where: { type: "HOLD" } })).toBe(2);
    expect(await balance("BTC", "LOCKED")).toBe("0.5");
    const other = (await createUser()).user.id;
    await expect(requestWithdrawal(db, crypto({ userId: other, idempotencyKey: "same" }))).rejects.toThrow(ValidationError);
  });

  it("does not replay a transfer of the other kind: a deposit key cannot be reused for a withdrawal, nor the reverse", async () => {
    await fund("BTC", "1");
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: EVM_ADDRESS });
    const deposit = await requestDeposit(db, { userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount: "0.1", proof: PNG, idempotencyKey: "dep-key" });
    await expect(requestWithdrawal(db, crypto({ idempotencyKey: "dep-key" }))).rejects.toThrow(/already used for a different request/);
    expect(await db.transfer.count({ where: { kind: "WITHDRAWAL" } })).toBe(0);
    expect(await db.ledgerEntry.count({ where: { type: "HOLD" } })).toBe(0);
    const withdrawal = await requestWithdrawal(db, crypto({ idempotencyKey: "wd-key" }));
    await expect(
      requestDeposit(db, { userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount: "0.1", proof: PNG, idempotencyKey: "wd-key" }),
    ).rejects.toThrow(/already used for a different request/);
    expect(deposit.transfer.kind).toBe("DEPOSIT");
    expect(withdrawal.transfer.kind).toBe("WITHDRAWAL");
  });
});
