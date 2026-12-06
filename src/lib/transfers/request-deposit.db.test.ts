import { beforeEach, describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { saveBankDetail } from "@/lib/transfers/bank-details";
import { requestDeposit, type DepositInput } from "@/lib/transfers/request";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const PNG = { name: "slip.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) };
const ETH = "0x" + "a".repeat(40);
const ETH_OVERRIDE = "0x" + "c".repeat(40);
let admin: string;
let userId: string;
let n = 0;

const crypto = (extra: Partial<DepositInput> = {}): DepositInput => ({
  userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount: "0.1", proof: PNG, idempotencyKey: `dep-${++n}`, ...extra,
});

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
  await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: ETH });
});

describe("requestDeposit", () => {
  it("creates a pending crypto deposit with the address snapshot, USD value and proof, and credits nothing", async () => {
    const { transfer, replayed } = await requestDeposit(db, crypto());
    expect(replayed).toBe(false);
    expect(transfer).toMatchObject({ kind: "DEPOSIT", method: "CRYPTO", status: "PENDING", network: "ERC20", address: ETH, bankCountry: null, provider: null });
    expect(transfer.reference).toMatch(/^TRX-[A-Z2-9]{8}$/);
    expect(transfer.amount.toFixed()).toBe("0.1");
    expect(transfer.usdValue.toFixed()).toBe("150");
    const proof = await db.transferProof.findUniqueOrThrow({ where: { transferId: transfer.id } });
    expect(proof).toMatchObject({ name: "slip.png", contentType: "image/png", size: 11 });
    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("snapshots the user's own address when an override exists", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: ETH_OVERRIDE });
    expect((await requestDeposit(db, crypto())).transfer.address).toBe(ETH_OVERRIDE);
  });

  it("buy crypto needs a funding provider and records it", async () => {
    await expect(requestDeposit(db, crypto({ method: "BUY_CRYPTO" }))).rejects.toThrow("Choose a funding method");
    await expect(requestDeposit(db, crypto({ method: "BUY_CRYPTO", provider: "toString" }))).rejects.toThrow("Choose a funding method");
    const { transfer } = await requestDeposit(db, crypto({ method: "BUY_CRYPTO", provider: "CHANGELLY" }));
    expect(transfer).toMatchObject({ method: "BUY_CRYPTO", provider: "CHANGELLY", address: ETH });
  });

  it("bank deposits are in USD for an enabled country only", async () => {
    const bank = { recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B" };
    await saveBankDetail(db, { actorId: admin, country: "GB", ...bank, enabled: true });
    await saveBankDetail(db, { actorId: admin, country: "DE", ...bank, enabled: false });
    const { transfer } = await requestDeposit(db, { userId, mode: "REAL", method: "BANK", country: "GB", amount: "250", proof: PNG, idempotencyKey: "bank-1" });
    expect(transfer).toMatchObject({ method: "BANK", bankCountry: "GB", address: null, network: null });
    expect(transfer.usdValue.toFixed()).toBe("250");
    for (const country of ["DE", "FR", undefined]) {
      await expect(
        requestDeposit(db, { userId, mode: "REAL", method: "BANK", country, amount: "250", proof: PNG, idempotencyKey: `bank-${country}` }),
      ).rejects.toThrow("Bank transfer is not available for that country");
    }
  });

  it("refuses bad requests with a clear message and creates nothing", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "BTC", network: "BITCOIN", mode: "REAL", address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" });
    await setDepositAddress(db, { actorId: admin, symbol: "BTC", network: "BITCOIN", mode: "REAL", userId, address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", enabled: false });
    const html = { name: "slip.png", bytes: new TextEncoder().encode("<html><script>x</script>") };
    const cases: [string, Partial<DepositInput>, RegExp][] = [
      ["a demo account", { mode: "DEMO" }, /real account/],
      ["no proof", { proof: null }, /Upload your payment proof/],
      ["html named png", { proof: html }, /Upload a PNG, JPEG, WebP or PDF file/],
      ["an unknown method", { method: "GIFT_CARD" }, /Choose a deposit method/],
      ["a network the token does not have", { network: "TRC20" }, /Choose a token and network/],
      ["a disabled address", { symbol: "BTC", network: "BITCOIN" }, /not available yet/],
      ["below the minimum in USD", { amount: "0.001" }, /minimum deposit is \$10\.00/],
      ["above the maximum in USD", { amount: "400" }, /maximum deposit is \$500,000\.00/],
      ["too many decimals", { amount: "0.123456789" }, /too many decimal places/],
      ["zero", { amount: "0" }, /greater than zero/],
      ["not a number", { amount: "abc" }, /Invalid amount/],
      ["a missing key", { idempotencyKey: " " }, /Missing request key/],
    ];
    for (const [label, extra, message] of cases) {
      await expect(requestDeposit(db, crypto(extra)), label).rejects.toThrow(message);
    }
    expect(await db.transfer.count()).toBe(0);
    expect(await db.transferProof.count()).toBe(0);
  });

  it("stores only a safe display name for a path-like file name", async () => {
    const { transfer } = await requestDeposit(db, crypto({ proof: { ...PNG, name: "..\\..\\secret\\x.png" } }));
    expect((await db.transferProof.findUniqueOrThrow({ where: { transferId: transfer.id } })).name).toBe("x.png");
  });

  it("is idempotent per key, and a key cannot be reused by another user", async () => {
    const first = await requestDeposit(db, crypto({ idempotencyKey: "same" }));
    const again = await requestDeposit(db, crypto({ idempotencyKey: "same" }));
    expect(again).toMatchObject({ replayed: true });
    expect(again.transfer.id).toBe(first.transfer.id);
    expect(await db.transfer.count()).toBe(1);
    const other = (await createUser()).user.id;
    await expect(requestDeposit(db, crypto({ userId: other, idempotencyKey: "same" }))).rejects.toThrow(ValidationError);
    expect(await db.transfer.count()).toBe(1);
  });

  it("two simultaneous submissions with one key create one transfer", async () => {
    const results = await Promise.all([requestDeposit(db, crypto({ idempotencyKey: "race" })), requestDeposit(db, crypto({ idempotencyKey: "race" }))]);
    expect(results[0].transfer.id).toBe(results[1].transfer.id);
    expect(await db.transfer.count()).toBe(1);
  });
});
