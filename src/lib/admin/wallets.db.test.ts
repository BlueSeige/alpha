import { beforeEach, describe, expect, it } from "vitest";
import { clearUserAddress, listAddressSlots } from "@/lib/admin/wallets";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const EVM_A = "0x" + "a".repeat(40);
const EVM_B = "0x" + "b".repeat(40);
let admin: string;
let userId: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("listAddressSlots", () => {
  it("lists every allowed asset and network pair, empty until an address is set", async () => {
    const slots = await listAddressSlots(db, admin, { mode: "REAL" });
    expect(slots.map((s) => `${s.symbol}:${s.network}`)).toEqual([
      "BTC:BITCOIN", "ETH:ERC20", "USDC:ERC20", "USDC:BEP20", "USDT:ERC20", "USDT:TRC20", "USDT:BEP20",
    ].sort());
    expect(slots.every((s) => s.source === "none" && s.address === null)).toBe(true);
  });

  it("shows the global address, and the user's own override instead of it, per mode", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: EVM_A });
    const global = await listAddressSlots(db, admin, { mode: "REAL" });
    expect(global.find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_A, source: "global", enabled: true });
    expect((await listAddressSlots(db, admin, { mode: "DEMO" })).find((s) => s.symbol === "ETH")?.source).toBe("none");

    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: EVM_B });
    expect((await listAddressSlots(db, admin, { mode: "REAL", userId })).find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_B, source: "user" });
    expect((await listAddressSlots(db, admin, { mode: "REAL" })).find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_A, source: "global" });
  });

  it("a disabled user override still wins, and shows as disabled", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: EVM_A });
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: EVM_B, enabled: false });
    expect((await listAddressSlots(db, admin, { mode: "REAL", userId })).find((s) => s.symbol === "ETH")).toMatchObject({ source: "user", enabled: false });
  });

  it("refuses non-admins", async () => {
    await expect(listAddressSlots(db, userId, { mode: "REAL" })).rejects.toThrow(NotAdminError);
  });
});

describe("clearUserAddress", () => {
  it("removes the override so the global address applies again, and audits it", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: EVM_A });
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: EVM_B });
    await clearUserAddress(db, { actorId: admin, userId, symbol: "ETH", network: "ERC20", mode: "REAL" });
    expect((await listAddressSlots(db, admin, { mode: "REAL", userId })).find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_A, source: "global" });
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "deposit_address.clear" } })).meta).toMatchObject({ symbol: "ETH", from: EVM_B });
    await expect(clearUserAddress(db, { actorId: admin, userId, symbol: "ETH", network: "ERC20", mode: "REAL" })).rejects.toThrow(ValidationError);
    await expect(clearUserAddress(db, { actorId: userId, userId, symbol: "ETH", network: "ERC20", mode: "REAL" })).rejects.toThrow(NotAdminError);
  });
});
