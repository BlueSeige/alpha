import { beforeEach, describe, expect, it } from "vitest";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { listDepositOptions, resolveDepositAddress, setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const A = `0x${"aa".repeat(20)}`;
const B = `0x${"bb".repeat(20)}`;
const C = `0x${"cc".repeat(20)}`;
const BTC = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

let admin: string;
let userId: string;
let otherId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
  otherId = (await createUser()).user.id;
});

const set = (extra: Record<string, unknown>) =>
  setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: A, ...extra } as never);

describe("setDepositAddress", () => {
  it("creates, updates in place and audits", async () => {
    await set({});
    await set({ address: B });
    expect(await db.depositAddress.count()).toBe(1);
    expect((await db.depositAddress.findFirstOrThrow()).address).toBe(B);
    expect(await db.auditLog.count({ where: { action: "deposit_address.set" } })).toBe(2);
  });

  it("validates the format, the asset and network pair, and the actor", async () => {
    await expect(set({ address: "0x123" })).rejects.toThrow(ValidationError);
    await expect(set({ symbol: "BTC", network: "ERC20" })).rejects.toThrow(/not supported/);
    await expect(set({ symbol: "XRP" })).rejects.toThrow(ValidationError);
    await expect(set({ actorId: userId })).rejects.toThrow(NotAdminError);
    expect(await db.depositAddress.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("resolveDepositAddress", () => {
  const args = (extra: Record<string, unknown> = {}) => ({ userId, mode: "REAL" as const, symbol: "ETH", network: "ERC20", ...extra });

  it("returns nothing when no address is configured", async () => {
    expect(await resolveDepositAddress(db, args())).toBeNull();
  });

  it("prefers the per-user address over the global one", async () => {
    await set({});
    await set({ userId, address: B });
    expect(await resolveDepositAddress(db, args())).toBe(B);
    expect(await resolveDepositAddress(db, args({ userId: otherId }))).toBe(A);
  });

  it("keeps DEMO and REAL addresses separate", async () => {
    await set({ mode: "REAL", address: A });
    expect(await resolveDepositAddress(db, args({ mode: "DEMO" }))).toBeNull();
    await set({ mode: "DEMO", address: C });
    expect(await resolveDepositAddress(db, args({ mode: "DEMO" }))).toBe(C);
    expect(await resolveDepositAddress(db, args({ mode: "REAL" }))).toBe(A);
  });

  it("a disabled per-user override hides the address even though the global one is enabled", async () => {
    await set({});
    await set({ userId, address: B, enabled: false });
    expect(await resolveDepositAddress(db, args())).toBeNull();
    expect(await resolveDepositAddress(db, args({ userId: otherId }))).toBe(A);
  });

  it("a disabled global address is not offered", async () => {
    await set({ enabled: false });
    expect(await resolveDepositAddress(db, args())).toBeNull();
  });
});

describe("listDepositOptions", () => {
  it("lists only enabled asset and network pairs for the user and mode", async () => {
    await set({});
    await set({ symbol: "BTC", network: "BITCOIN", address: BTC });
    await set({ symbol: "ETH", network: "ERC20", mode: "DEMO", address: C });
    await set({ symbol: "ETH", network: "ERC20", userId: otherId, address: B, enabled: false });

    const mine = await listDepositOptions(db, { userId, mode: "REAL" });
    expect(mine.map((o) => `${o.symbol}:${o.network}`).sort()).toEqual(["BTC:BITCOIN", "ETH:ERC20"]);
    expect(mine.find((o) => o.symbol === "ETH")).toMatchObject({ name: "Ethereum", networkLabel: "Erc20" });

    const others = await listDepositOptions(db, { userId: otherId, mode: "REAL" });
    expect(others.map((o) => o.symbol)).toEqual(["BTC"]);

    expect((await listDepositOptions(db, { userId, mode: "DEMO" })).map((o) => o.symbol)).toEqual(["ETH"]);
  });
});
