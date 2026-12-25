import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { NotAdminError, NotFoundError } from "@/lib/ledger/errors";
import { approveWithdrawal, confirmDeposit } from "@/lib/transfers/decide";
import { createWithdrawalCode } from "@/lib/transfers/codes";
import { listQueue, pendingCounts, readProof } from "@/lib/transfers/queue";
import { requestDeposit, requestWithdrawal } from "@/lib/transfers/request";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const PNG = { name: "slip.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 8]) };
let admin: string;
let alice: string;
let bob: string;
let aliceReal: string;
let n = 0;

const deposit = async (userId: string) =>
  (await requestDeposit(db, { userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount: "0.1", proof: PNG, idempotencyKey: `d-${++n}` })).transfer;
const withdrawal = async (userId: string, key: string) => {
  const code = `WD-${key}`;
  await createWithdrawalCode(db, { actorId: admin, code });
  return (await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank", amount: "20", code, idempotencyKey: key })).transfer;
};

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const a = await createUser();
  alice = a.user.id;
  aliceReal = a.accountIds.REAL;
  bob = (await createUser()).user.id;
  await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: "0x" + "a".repeat(40) });
});

describe("listQueue and pendingCounts", () => {
  it("lists pending oldest first and decided newest first, with the user and proof flag", async () => {
    const first = await deposit(alice);
    const second = await deposit(bob);
    const third = await deposit(alice);
    await confirmDeposit(db, { actorId: admin, transferId: first.id, receivedAmount: "0.1" });
    await confirmDeposit(db, { actorId: admin, transferId: third.id, receivedAmount: "0.2" });
    const { pending, decided } = await listQueue(db, admin, "DEPOSIT");
    expect(pending.map((r) => r.id)).toEqual([second.id]);
    expect(decided.map((r) => r.id)).toEqual([third.id, first.id]);
    expect(pending[0]).toMatchObject({ userId: bob, userEmail: expect.stringContaining("@example.com"), symbol: "ETH", network: "ERC20", hasProof: true, amount: "0.1", creditedAmount: null });
    expect(decided[0]).toMatchObject({ creditedAmount: "0.2", status: "COMPLETED" });
    expect((await listQueue(db, admin, "WITHDRAWAL")).pending).toEqual([]);
  });

  it("counts pending deposits and withdrawals", async () => {
    await deposit(alice);
    await deposit(bob);
    await adminCredit(db, { actorId: admin, accountId: aliceReal, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal(alice, "w1");
    expect(await pendingCounts(db, admin)).toEqual({ deposits: 2, withdrawals: 1 });
    await approveWithdrawal(db, { actorId: admin, transferId: w.id });
    expect(await pendingCounts(db, admin)).toEqual({ deposits: 2, withdrawals: 0 });
  });

  it("is admin only", async () => {
    await expect(listQueue(db, alice, "DEPOSIT")).rejects.toThrow(NotAdminError);
    await expect(pendingCounts(db, alice)).rejects.toThrow(NotAdminError);
  });
});

describe("readProof", () => {
  it("lets the owner and an admin read it, and nobody else", async () => {
    const t = await deposit(alice);
    const own = await readProof(db, alice, t.id);
    expect(own).toMatchObject({ name: "slip.png", contentType: "image/png", size: 10 });
    expect(Array.from(own.data)).toEqual(Array.from(PNG.bytes));
    expect((await readProof(db, admin, t.id)).name).toBe("slip.png");
    await expect(readProof(db, bob, t.id)).rejects.toThrow(NotFoundError);
    await expect(readProof(db, "ghost", t.id)).rejects.toThrow(NotFoundError);
  });

  it("answers a missing transfer and a transfer without a proof the same way", async () => {
    await adminCredit(db, { actorId: admin, accountId: aliceReal, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal(alice, "w2");
    await expect(readProof(db, alice, w.id)).rejects.toThrow("Unknown transfer");
    await expect(readProof(db, alice, "does-not-exist")).rejects.toThrow("Unknown transfer");
  });
});
