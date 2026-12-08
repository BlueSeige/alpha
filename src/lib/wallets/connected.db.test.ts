import { beforeEach, describe, expect, it } from "vitest";
import { addConnectedWallet, listConnectedWallets, listMyConnectedWallets, MAX_CONNECTED_WALLETS, removeConnectedWallet } from "@/lib/wallets/connected";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

const EVM = (c: string) => "0x" + c.repeat(40);
const BTC = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const TRON = "T" + "A".repeat(33);
let admin: string;
let userId: string;

const add = (extra: Partial<Parameters<typeof addConnectedWallet>[1]> = {}) =>
  addConnectedWallet(db, { userId, label: "Main", network: "ERC20", address: EVM("a"), ...extra });

beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("connected wallets", () => {
  it("adds a valid address per network and audits", async () => {
    await add();
    await add({ network: "BEP20", address: EVM("b") });
    await add({ network: "BITCOIN", address: BTC });
    await add({ network: "TRC20", address: TRON });
    expect(await listMyConnectedWallets(db, userId)).toHaveLength(4);
    expect(await db.auditLog.count({ where: { action: "wallet.connect", userId } })).toBe(4);
  });

  it("validates the label, the network and the address format", async () => {
    await expect(add({ label: " " })).rejects.toThrow(/name/);
    await expect(add({ label: "x".repeat(41) })).rejects.toThrow(/too long/);
    await expect(add({ network: "SOLANA" })).rejects.toThrow(/Choose a network/);
    await expect(add({ address: "0x123" })).rejects.toThrow(/valid Erc20/);
    await expect(add({ network: "BITCOIN", address: EVM("a") })).rejects.toThrow(/valid Bitcoin/);
    await expect(add({ network: "TRC20", address: BTC })).rejects.toThrow(/valid Trc20/);
    expect(await db.connectedWallet.count()).toBe(0);
  });

  it("refuses a duplicate", async () => {
    await add();
    await expect(add({ label: "Again" })).rejects.toThrow(/already connected/);
  });

  it("allows at most five, even when added at the same time", async () => {
    await Promise.allSettled(Array.from({ length: 8 }, (_, i) => add({ address: EVM(String(i)), label: `W${i}` })));
    expect(await db.connectedWallet.count({ where: { userId } })).toBe(MAX_CONNECTED_WALLETS);
    await expect(add({ address: EVM("f") })).rejects.toThrow(/at most 5/);
  });

  it("remove is scoped to the owner", async () => {
    const mine = await add();
    const other = (await createUser()).user.id;
    await expect(removeConnectedWallet(db, { userId: other, id: mine.id })).rejects.toThrow(/Unknown wallet/);
    expect(await db.connectedWallet.count()).toBe(1);
    await removeConnectedWallet(db, { userId, id: mine.id });
    expect(await db.connectedWallet.count()).toBe(0);
    expect(await db.auditLog.count({ where: { action: "wallet.disconnect" } })).toBe(1);
    await expect(removeConnectedWallet(db, { userId, id: mine.id })).rejects.toThrow(/Unknown wallet/);
  });

  it("the admin list is admin only", async () => {
    await add();
    expect(await listConnectedWallets(db, admin, userId)).toHaveLength(1);
    await expect(listConnectedWallets(db, userId, userId)).rejects.toThrow();
  });
});
