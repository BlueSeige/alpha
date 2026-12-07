import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { saveBankDetail } from "@/lib/transfers/bank-details";
import { getDepositChoices, getWithdrawChoices, listTransfers } from "@/lib/transfers/queries";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const ETH_A = "0x" + "a".repeat(40);
const ETH_B = "0x" + "b".repeat(40);
let admin: string;
let userId: string;
let realAccount: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  realAccount = u.accountIds.REAL;
});

describe("getDepositChoices", () => {
  it("offers only enabled REAL addresses, the user's override winning, plus bank options and balances", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: ETH_A });
    await setDepositAddress(db, { actorId: admin, symbol: "USDT", network: "TRC20", mode: "REAL", address: "T" + "A".repeat(33), enabled: false });
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "DEMO", address: ETH_B });
    await saveBankDetail(db, { actorId: admin, country: "GB", recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B", enabled: true });
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "ETH", amount: "2", reason: "x" });

    let choices = await getDepositChoices(db, userId);
    expect(choices.crypto).toEqual([
      expect.objectContaining({ symbol: "ETH", network: "ERC20", networkLabel: "Erc20", address: ETH_A, priceUsd: "1500", scale: 8 }),
    ]);
    expect(choices.banks.map((b) => b.country)).toEqual(["GB"]);
    expect(choices.balances).toEqual({ ETH: "2" });

    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: ETH_B });
    choices = await getDepositChoices(db, userId);
    expect(choices.crypto[0].address).toBe(ETH_B);
  });

  it("is empty when the admin has set nothing", async () => {
    expect(await getDepositChoices(db, userId)).toEqual({ crypto: [], banks: [], balances: {} });
  });
});

describe("getWithdrawChoices", () => {
  it("lists the deposit-capable crypto assets and the fiat assets with their available balance", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "BTC", amount: "0.5", reason: "x" });
    const rows = await getWithdrawChoices(db, userId);
    const bySymbol = Object.fromEntries(rows.map((r) => [r.symbol, r]));
    expect(Object.keys(bySymbol).sort()).toEqual(["BTC", "ETH", "USD", "USDC", "USDT"]);
    expect(bySymbol.BTC).toMatchObject({ kind: "CRYPTO", available: "0.5", networks: [{ code: "BITCOIN", label: "Bitcoin" }] });
    expect(bySymbol.USDT.networks.map((n) => n.code)).toEqual(["ERC20", "TRC20", "BEP20"]);
    expect(bySymbol.USD).toMatchObject({ kind: "FIAT", available: "0", networks: [] });
    expect(bySymbol.AAPL).toBeUndefined();
  });
});

describe("listTransfers", () => {
  let assetId: string;
  let n = 0;
  const make = (extra: Record<string, unknown> = {}) => {
    n += 1;
    return db.transfer.create({
      data: {
        userId, assetId, kind: "DEPOSIT", method: "BANK", reference: `TRX-${n}`, amount: "100", usdValue: "100", idempotencyKey: `k-${n}`,
        createdAt: new Date(Date.now() + n * 1000), // distinct times, so "newest first" is deterministic
        ...extra,
      } as never,
    });
  };
  beforeEach(async () => {
    assetId = (await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } })).id;
  });

  it("returns the user's own rows of one kind, newest first, with the credited amount once decided", async () => {
    await make({ reference: "TRX-OLD" });
    await make({ reference: "TRX-DONE", status: "COMPLETED", decidedAt: new Date(), decidedBy: "a", creditedAmount: "90" });
    await make({ kind: "WITHDRAWAL", reference: "TRX-W" });
    const other = (await createUser()).user.id;
    await make({ userId: other, reference: "TRX-OTHER" });
    const rows = await listTransfers(db, userId, "DEPOSIT");
    expect(rows.map((r) => r.reference)).toEqual(["TRX-DONE", "TRX-OLD"]);
    expect(rows[0]).toMatchObject({ amount: "90", symbol: "USD", assetKind: "FIAT", status: "COMPLETED" });
    expect(rows[1].amount).toBe("100");
  });

  it("filters by status and searches reference or symbol, treating % and _ literally", async () => {
    await make({ reference: "TRX-AB_CD" });
    await make({ reference: "TRX-ABXCD", status: "COMPLETED", decidedAt: new Date(), decidedBy: "a" });
    expect((await listTransfers(db, userId, "DEPOSIT", { status: "COMPLETED" })).map((r) => r.reference)).toEqual(["TRX-ABXCD"]);
    expect((await listTransfers(db, userId, "DEPOSIT", { status: "bogus" }))).toHaveLength(2);
    expect((await listTransfers(db, userId, "DEPOSIT", { q: "ab_cd" })).map((r) => r.reference)).toEqual(["TRX-AB_CD"]);
    expect(await listTransfers(db, userId, "DEPOSIT", { q: "%" })).toHaveLength(0);
    expect(await listTransfers(db, userId, "DEPOSIT", { q: "usd" })).toHaveLength(2);
  });
});
