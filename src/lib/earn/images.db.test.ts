import { beforeEach, describe, expect, it } from "vitest";
import { saveEarnProduct, type SaveEarnProductInput } from "@/lib/earn/admin";
import { readEarnImage } from "@/lib/earn/images";
import { EARN_IMAGE_MAX_BYTES } from "@/lib/earn/art";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let user: string;

const png = (extra = 8) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(extra).fill(7)]);
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const webp = () => new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2]);
const pic = (bytes: Uint8Array, name = "me.png") => ({ name, bytes });

const re = (extra: Partial<SaveEarnProductInput> = {}): SaveEarnProductInput => ({
  actorId: admin, kind: "REAL_ESTATE", name: "Harbor", description: "", assetSymbol: "USD", roiPct: "3", termDays: "30", cycle: "DAILY",
  minAmount: "100", maxAmount: "", enabled: true, sortOrder: "", totalUnits: "10", ...extra,
});
const profile = { handle: "@p", followers: "1", winRatePct: "50", profitSharePct: "10", wins: "1", losses: "1", trades: "2" };
const copy = (extra: Partial<SaveEarnProductInput> = {}): SaveEarnProductInput => ({ ...re({ kind: "COPY", termDays: "", totalUnits: "", profile }), ...extra });
const profileOf = async (id: string) => (await db.earnProduct.findUniqueOrThrow({ where: { id } })).profile as Record<string, unknown> | null;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  user = (await createUser()).user.id;
});

describe("uploaded earn pictures", () => {
  it("stores the bytes with the type taken from the file, links them to the product and audits", async () => {
    const { id } = await saveEarnProduct(db, re({ image: pic(jpeg(), "photo.png") }));
    const profile = await profileOf(id);
    const imageId = profile?.imageId as string;
    const row = await db.earnImage.findUniqueOrThrow({ where: { id: imageId } });
    expect(row).toMatchObject({ productId: id, contentType: "image/jpeg", sizeBytes: 8, uploadedBy: admin });
    expect(Buffer.from(row.bytes)).toEqual(Buffer.from(jpeg()));
    const read = await readEarnImage(db, imageId);
    expect(read).toMatchObject({ contentType: "image/jpeg", size: 8 });
    expect(await readEarnImage(db, "nope")).toBeNull();
    const audit = await db.auditLog.findMany({ where: { action: "earn.image" } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: admin, targetType: "EarnProduct", targetId: id });
    expect(audit[0].meta).toMatchObject({ op: "upload", imageId, contentType: "image/jpeg" });
  });

  it("accepts PNG and WebP for an expert and keeps the profile fields next to the picture id", async () => {
    const png1 = await saveEarnProduct(db, copy({ image: pic(png()) }));
    expect(await profileOf(png1.id)).toMatchObject({ handle: "@p", imageId: expect.any(String) });
    const web = await saveEarnProduct(db, copy({ name: "Other", image: pic(webp(), "x.webp") }));
    const imageId = (await profileOf(web.id))?.imageId as string;
    expect((await db.earnImage.findUniqueOrThrow({ where: { id: imageId } })).contentType).toBe("image/webp");
  });

  it("refuses files that are not PNG, JPEG or WebP by their bytes, empty or too large, and writes nothing", async () => {
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    const gif = new TextEncoder().encode("GIF89a....");
    const pdf = new TextEncoder().encode("%PDF-1.4 hello");
    for (const bad of [html, svg, gif, pdf]) await expect(saveEarnProduct(db, re({ image: pic(bad, "evil.png") }))).rejects.toThrow(/PNG, JPEG or WebP/);
    await expect(saveEarnProduct(db, re({ image: pic(new Uint8Array(0)) }))).rejects.toThrow(/Choose a picture/);
    await expect(saveEarnProduct(db, re({ image: pic(png(EARN_IMAGE_MAX_BYTES)) }))).rejects.toThrow(/too large/);
    expect(await db.earnImage.count()).toBe(0);
    expect(await db.earnProduct.count()).toBe(0);
    expect(await db.auditLog.count({ where: { action: "earn.image" } })).toBe(0);
  });

  it("refuses a picture for stake and mining products", async () => {
    await expect(saveEarnProduct(db, re({ kind: "STAKE", assetSymbol: "BTC", totalUnits: "", minAmount: "0.01", image: pic(png()) }))).rejects.toThrow(/experts and real-estate/);
    expect(await db.earnImage.count()).toBe(0);
  });

  it("refuses a non-admin and stores nothing", async () => {
    await expect(saveEarnProduct(db, re({ actorId: user, image: pic(png()) }))).rejects.toThrow();
    expect(await db.earnImage.count()).toBe(0);
  });

  it("replaces: the new upload gets a new id and the old row is deleted", async () => {
    const { id } = await saveEarnProduct(db, re({ image: pic(png()) }));
    const first = (await profileOf(id))?.imageId as string;
    await saveEarnProduct(db, re({ id, image: pic(jpeg()) }));
    const second = (await profileOf(id))?.imageId as string;
    expect(second).not.toBe(first);
    expect(await db.earnImage.findUnique({ where: { id: first } })).toBeNull();
    expect(await db.earnImage.count()).toBe(1);
    const ops = (await db.auditLog.findMany({ where: { action: "earn.image" }, orderBy: { createdAt: "asc" } })).map((a) => (a.meta as { op: string }).op);
    expect(ops).toEqual(["upload", "replace"]);
  });

  it("keeps the picture when an edit sends none, and keeps it next to a built-in art key", async () => {
    const { id } = await saveEarnProduct(db, re({ image: pic(png()) }));
    const imageId = (await profileOf(id))?.imageId;
    await saveEarnProduct(db, re({ id, name: "Renamed", imageKey: "villa-dusk" }));
    expect(await profileOf(id)).toEqual({ imageKey: "villa-dusk", imageId });
    expect(await db.earnImage.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: "earn.image" } })).toBe(1);
  });

  it("removes: the row and the reference go, the built-in art key stays", async () => {
    const { id } = await saveEarnProduct(db, copy({ image: pic(png()), imageKey: "teal" }));
    await saveEarnProduct(db, copy({ id, imageKey: "teal", removeImage: true }));
    expect(await db.earnImage.count()).toBe(0);
    expect(await profileOf(id)).toMatchObject({ handle: "@p", imageKey: "teal" });
    expect(await profileOf(id)).not.toHaveProperty("imageId");
    const removal = await db.auditLog.findFirstOrThrow({ where: { action: "earn.image" }, orderBy: { createdAt: "desc" } });
    expect(removal.meta).toMatchObject({ op: "remove", removed: 1 });
    // Removing again changes nothing and writes no second audit row.
    await saveEarnProduct(db, copy({ id, imageKey: "teal", removeImage: true }));
    expect(await db.auditLog.count({ where: { action: "earn.image" } })).toBe(2);
  });

  it("an upload together with a removal flag still uploads, and a failed save leaves no picture behind", async () => {
    const { id } = await saveEarnProduct(db, re({ image: pic(png()) }));
    await saveEarnProduct(db, re({ id, image: pic(jpeg()), removeImage: true }));
    expect(await db.earnImage.count()).toBe(1);
    await expect(saveEarnProduct(db, re({ id: "ghost", image: pic(png()) }))).rejects.toThrow(/Unknown product/);
    expect(await db.earnImage.count()).toBe(1);
  });

  it("surfaces the picture id on the product row", async () => {
    const { id } = await saveEarnProduct(db, re({ image: pic(png()) }));
    const { listProducts } = await import("@/lib/earn/queries");
    const [row] = await listProducts(db, "REAL_ESTATE", { includeDisabled: true });
    expect(row.imageId).toBe((await profileOf(id))?.imageId);
  });
});
