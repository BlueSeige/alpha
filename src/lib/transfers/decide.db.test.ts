import { beforeEach, describe, expect, it } from "vitest";
import { liftRestriction, restrictUser } from "@/lib/admin/restrictions";
import { adminCredit } from "@/lib/ledger/admin";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { loadAccountSummary } from "@/lib/summary";
import { createWithdrawalCode } from "@/lib/transfers/codes";
import { approveWithdrawal, confirmDeposit, declineDeposit, declineWithdrawal } from "@/lib/transfers/decide";
import { requestDeposit, requestWithdrawal } from "@/lib/transfers/request";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const PNG = { name: "slip.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]) };
const BANK = "Account 12345678, Test Bank, SWIFT TESTGB2L";
let admin: string;
let userId: string;
let realAccount: string;
let n = 0;

const balance = async (symbol: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId: realAccount, bucket, asset: { symbol } } }))?.amount.toFixed() ?? "0";
const deposit = async (amount = "0.1") =>
  (await requestDeposit(db, { userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount, proof: PNG, idempotencyKey: `d-${++n}` })).transfer;
const withdrawal = async (amount = "60") => {
  const code = `WD-${++n}`;
  await createWithdrawalCode(db, { actorId: admin, code });
  return (await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: BANK, amount, code, idempotencyKey: `w-${++n}` })).transfer;
};
const statusOf = async (id: string) => (await db.transfer.findUniqueOrThrow({ where: { id } })).status;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  realAccount = u.accountIds.REAL;
  await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: "0x" + "a".repeat(40) });
});

describe("confirmDeposit", () => {
  it("credits the amount the admin actually received, not the claim, and tells the user", async () => {
    const t = await deposit("0.1"); // claimed $150
    const { reference } = await confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.12" });
    expect(reference).toBe(t.reference);
    expect(await balance("ETH", "AVAILABLE")).toBe("0.12");
    const done = await db.transfer.findUniqueOrThrow({ where: { id: t.id } });
    expect(done).toMatchObject({ status: "COMPLETED", decidedBy: admin });
    expect(done.creditedAmount?.toFixed()).toBe("0.12");
    expect(done.usdValue.toFixed()).toBe("180");
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "DEPOSIT" } });
    expect(entry).toMatchObject({ reference: t.reference, actorId: admin, bucket: "AVAILABLE" });
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Deposit confirmed");
    expect(note.body).toContain(t.reference);
    expect(await db.auditLog.count({ where: { action: "transfer.deposit_confirm", targetId: t.id } })).toBe(1);
    expect((await loadAccountSummary(db, userId)).totalDeposits).toBe(180);
  });

  it("cannot be confirmed twice, even simultaneously: the balance is credited once", async () => {
    const t = await deposit();
    const results = await Promise.allSettled([
      confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" }),
      confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await balance("ETH", "AVAILABLE")).toBe("0.1");
    await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" })).rejects.toThrow("This transfer has already been decided");
    expect(await db.ledgerEntry.count({ where: { type: "DEPOSIT" } })).toBe(1);
  });

  it("refuses an invalid received amount and leaves the transfer pending", async () => {
    const t = await deposit();
    for (const [received, message] of [["0", /greater than zero/], ["0.123456789", /too many decimal places/], ["400", /maximum deposit of \$500,000\.00/], ["x", /Invalid amount/]] as const) {
      await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: received })).rejects.toThrow(message);
    }
    expect(await statusOf(t.id)).toBe("PENDING");
    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("refuses a withdrawal id and an unknown id", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal();
    await expect(confirmDeposit(db, { actorId: admin, transferId: w.id, receivedAmount: "1" })).rejects.toThrow("That is not a deposit");
    await expect(declineDeposit(db, { actorId: admin, transferId: w.id, reason: "x" })).rejects.toThrow("That is not a deposit");
    expect(await statusOf(w.id)).toBe("PENDING");
    await expect(confirmDeposit(db, { actorId: admin, transferId: "nope", receivedAmount: "1" })).rejects.toThrow(NotFoundError);
  });
});

describe("declineDeposit", () => {
  it("needs a reason, changes no balance, tells the user why, and cannot be undone", async () => {
    const t = await deposit();
    await expect(declineDeposit(db, { actorId: admin, transferId: t.id, reason: "  " })).rejects.toThrow("A reason is required");
    await declineDeposit(db, { actorId: admin, transferId: t.id, reason: "no funds received" });
    expect(await db.transfer.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ status: "DECLINED", declineReason: "no funds received" });
    expect(await db.ledgerEntry.count()).toBe(0);
    expect((await db.notification.findFirstOrThrow({ where: { userId } })).body).toContain("no funds received");
    await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" })).rejects.toThrow("already been decided");
  });
});

describe("approveWithdrawal", () => {
  it("settles the hold: the locked funds leave for good and the user is told", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    await approveWithdrawal(db, { actorId: admin, transferId: w.id });
    expect(await balance("USD", "AVAILABLE")).toBe("40");
    expect(await balance("USD", "LOCKED")).toBe("0");
    expect(await statusOf(w.id)).toBe("COMPLETED");
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "WITHDRAWAL" } });
    expect(entry).toMatchObject({ reference: w.reference, bucket: "LOCKED", actorId: admin });
    expect(entry.amount.toFixed()).toBe("-60");
    expect((await db.notification.findFirstOrThrow({ where: { userId } })).title).toBe("Withdrawal approved");
    expect((await loadAccountSummary(db, userId)).totalWithdrawals).toBe(60);
  });

  it("refuses a deposit id", async () => {
    const t = await deposit();
    await expect(approveWithdrawal(db, { actorId: admin, transferId: t.id })).rejects.toThrow("That is not a withdrawal");
    await expect(declineWithdrawal(db, { actorId: admin, transferId: t.id, reason: "x" })).rejects.toThrow("That is not a withdrawal");
    expect(await statusOf(t.id)).toBe("PENDING");
  });

  it("a second, sequential approval fails and only one WITHDRAWAL entry exists", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    await approveWithdrawal(db, { actorId: admin, transferId: w.id });
    await expect(approveWithdrawal(db, { actorId: admin, transferId: w.id })).rejects.toThrow("This transfer has already been decided");
    expect(await db.ledgerEntry.count({ where: { type: "WITHDRAWAL" } })).toBe(1);
    expect(await balance("USD", "AVAILABLE")).toBe("40");
  });

  it.each([
    ["withdrawals are locked after the request", "WITHDRAWALS_LOCKED", /Withdrawals are locked: chargeback review\. Decline it, or lift the restriction first/],
    ["the user is suspended after the request", "SUSPENDED", /Your account is suspended: chargeback review\. Decline it, or lift the restriction first/],
  ] as const)("is refused when %s, changing nothing; declining still works", async (_label, kind, message) => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    await restrictUser(db, { actorId: admin, userId, kind, reason: "chargeback review" });
    const before = await db.ledgerEntry.count();
    await expect(approveWithdrawal(db, { actorId: admin, transferId: w.id })).rejects.toThrow(message);
    expect(await statusOf(w.id)).toBe("PENDING");
    expect(await balance("USD", "AVAILABLE")).toBe("40");
    expect(await balance("USD", "LOCKED")).toBe("60");
    expect(await db.ledgerEntry.count()).toBe(before);
    expect(await db.auditLog.count({ where: { action: "transfer.withdrawal_approve" } })).toBe(0);
    await declineWithdrawal(db, { actorId: admin, transferId: w.id, reason: "restricted account" });
    expect(await statusOf(w.id)).toBe("DECLINED");
    expect(await balance("USD", "AVAILABLE")).toBe("100");
    expect(await balance("USD", "LOCKED")).toBe("0");
  });

  it("can be approved once the restriction is lifted", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    await restrictUser(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "review" });
    await expect(approveWithdrawal(db, { actorId: admin, transferId: w.id })).rejects.toThrow("Withdrawals are locked");
    await liftRestriction(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "cleared" });
    await approveWithdrawal(db, { actorId: admin, transferId: w.id });
    expect(await statusOf(w.id)).toBe("COMPLETED");
  });
});

describe("declineWithdrawal", () => {
  it("releases the hold back to available and records the reason", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    await expect(declineWithdrawal(db, { actorId: admin, transferId: w.id, reason: "" })).rejects.toThrow("A reason is required");
    await declineWithdrawal(db, { actorId: admin, transferId: w.id, reason: "details incomplete" });
    expect(await balance("USD", "AVAILABLE")).toBe("100");
    expect(await balance("USD", "LOCKED")).toBe("0");
    expect(await db.transfer.findUniqueOrThrow({ where: { id: w.id } })).toMatchObject({ status: "DECLINED", declineReason: "details incomplete" });
    expect(await db.ledgerEntry.count({ where: { type: "RELEASE" } })).toBe(2);
    expect((await db.notification.findFirstOrThrow({ where: { userId } })).body).toContain("returned to your available balance");
  });

  it("an approval and a decline racing each other move the funds exactly once", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    const results = await Promise.allSettled([
      approveWithdrawal(db, { actorId: admin, transferId: w.id }),
      declineWithdrawal(db, { actorId: admin, transferId: w.id, reason: "race" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const approved = results[0].status === "fulfilled";
    expect(await balance("USD", "LOCKED")).toBe("0");
    expect(await db.ledgerEntry.count({ where: { type: "WITHDRAWAL" } })).toBe(approved ? 1 : 0);
    expect(await db.ledgerEntry.count({ where: { type: "RELEASE" } })).toBe(approved ? 0 : 2);
    expect(await balance("USD", "AVAILABLE")).toBe(approved ? "40" : "100");
    expect(await statusOf(w.id)).toBe(approved ? "COMPLETED" : "DECLINED");
  });
});

it("a failed decision leaves nothing half done", async () => {
  const t = await deposit();
  await db.asset.update({ where: { symbol: "ETH" }, data: { enabled: false } }); // the ledger refuses a disabled asset
  await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" })).rejects.toThrow(ValidationError);
  expect(await statusOf(t.id)).toBe("PENDING");
  expect(await db.notification.count()).toBe(0);
  expect(await db.auditLog.count({ where: { action: "transfer.deposit_confirm" } })).toBe(0);
});
