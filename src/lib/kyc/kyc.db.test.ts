import { beforeEach, describe, expect, it } from "vitest";
import { approveKyc, listKycQueue, myKycStatus, pendingKycCount, readKycDocument, rejectKyc } from "@/lib/kyc/review";
import { submitKyc, type KycFiles } from "@/lib/kyc/submit";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

const png = (name: string) => ({ name, bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]) });
const ALL: KycFiles = { FRONT: png("front.png"), BACK: png("back.png"), SELFIE: png("selfie.png") };
let admin: string;
let userId: string;

const submit = (docType = "ID_CARD", files: KycFiles = ALL) => submitKyc(db, { userId, docType, files });
const status = async (id = userId) => (await db.user.findUniqueOrThrow({ where: { id } })).verificationStatus;

beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("submitKyc", () => {
  it("stores the documents, moves the user to PENDING and audits without the file bytes", async () => {
    const { id } = await submit();
    expect(await status()).toBe("PENDING");
    const row = await db.kycSubmission.findUniqueOrThrow({ where: { id }, include: { documents: true } });
    expect(row).toMatchObject({ status: "PENDING", docType: "ID_CARD" });
    expect(row.documents.map((d) => d.side).sort()).toEqual(["BACK", "FRONT", "SELFIE"]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "kyc.submit", userId } });
    expect(JSON.stringify(audit.meta)).not.toMatch(/PNG|137|data/i);
  });

  it("a passport needs no back", async () => {
    await submit("PASSPORT", { FRONT: ALL.FRONT, SELFIE: ALL.SELFIE });
    expect(await db.kycDocument.count()).toBe(2);
  });

  it("refuses a missing file, an unknown type, a bad file and an oversized set", async () => {
    await expect(submit("ID_CARD", { FRONT: ALL.FRONT, SELFIE: ALL.SELFIE })).rejects.toThrow(/Upload the back/);
    await expect(submit("VISA")).rejects.toThrow(/document type/);
    await expect(submit("ID_CARD", { ...ALL, BACK: { name: "x.png", bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]) } })).rejects.toThrow();
    const big = { name: "big.png", bytes: new Uint8Array(2_500_000).fill(1) };
    big.bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await expect(submit("ID_CARD", { FRONT: big, BACK: big, SELFIE: ALL.SELFIE })).rejects.toThrow(/too large/);
    expect(await db.kycSubmission.count()).toBe(0);
    expect(await status()).toBe("UNVERIFIED");
  });

  it("refuses a second pending request, even two at once, and an already verified user", async () => {
    await submit();
    await expect(submit()).rejects.toThrow(/already have a verification/);
    expect(await db.kycSubmission.count()).toBe(1);
    await db.user.update({ where: { id: userId }, data: { verificationStatus: "VERIFIED" } });
    await expect(submit()).rejects.toThrow(/already verified/);

    const other = (await createUser()).user.id;
    const results = await Promise.allSettled([submitKyc(db, { userId: other, docType: "ID_CARD", files: ALL }), submitKyc(db, { userId: other, docType: "ID_CARD", files: ALL })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.kycSubmission.count({ where: { userId: other } })).toBe(1);
  });
});

describe("approve and reject", () => {
  it("approve verifies the user, notifies and audits", async () => {
    const { id } = await submit();
    expect(await pendingKycCount(db, admin)).toBe(1);
    await approveKyc(db, { actorId: admin, submissionId: id });
    expect(await status()).toBe("VERIFIED");
    expect(await db.kycSubmission.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "APPROVED", decidedBy: admin });
    expect(await db.notification.count({ where: { userId, title: "Identity verified" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "kyc.approve" } })).toBe(1);
    expect(await pendingKycCount(db, admin)).toBe(0);
    expect(await myKycStatus(db, userId)).toMatchObject({ status: "VERIFIED", rejection: null });
  });

  it("reject needs a reason, resets the user, and lets them submit again", async () => {
    const { id } = await submit();
    await expect(rejectKyc(db, { actorId: admin, submissionId: id, reason: " " })).rejects.toThrow();
    expect(await status()).toBe("PENDING");
    await rejectKyc(db, { actorId: admin, submissionId: id, reason: "Blurry photo" });
    expect(await status()).toBe("UNVERIFIED");
    expect((await myKycStatus(db, userId)).rejection?.reason).toBe("Blurry photo");
    expect(await db.notification.count({ where: { userId, title: "Identity verification declined" } })).toBe(1);
    await submit();
    expect(await status()).toBe("PENDING");
    expect((await myKycStatus(db, userId)).rejection).toBeNull();
  });

  it("does not clobber a status an administrator set by hand", async () => {
    const { id } = await submit();
    await db.user.update({ where: { id: userId }, data: { verificationStatus: "VERIFIED" } });
    await rejectKyc(db, { actorId: admin, submissionId: id, reason: "Late" });
    expect(await status()).toBe("VERIFIED");
  });

  it("exactly one of several simultaneous decisions wins", async () => {
    const { id } = await submit();
    const results = await Promise.allSettled([
      approveKyc(db, { actorId: admin, submissionId: id }),
      rejectKyc(db, { actorId: admin, submissionId: id, reason: "No" }),
      approveKyc(db, { actorId: admin, submissionId: id }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.notification.count({ where: { userId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: { in: ["kyc.approve", "kyc.reject"] } } })).toBe(1);
    await expect(approveKyc(db, { actorId: admin, submissionId: id })).rejects.toThrow(/already been decided/);
  });

  it("refuses non-admins and unknown requests", async () => {
    const { id } = await submit();
    await expect(approveKyc(db, { actorId: userId, submissionId: id })).rejects.toThrow();
    await expect(rejectKyc(db, { actorId: userId, submissionId: id, reason: "x" })).rejects.toThrow();
    await expect(listKycQueue(db, userId)).rejects.toThrow();
    await expect(pendingKycCount(db, userId)).rejects.toThrow();
    await expect(approveKyc(db, { actorId: admin, submissionId: "nope" })).rejects.toThrow(/Unknown verification request/);
    expect(await status()).toBe("PENDING");
  });

  it("the queue splits pending from decided", async () => {
    const { id } = await submit();
    expect((await listKycQueue(db, admin)).pending.map((r) => r.id)).toEqual([id]);
    await approveKyc(db, { actorId: admin, submissionId: id });
    const queue = await listKycQueue(db, admin);
    expect(queue.pending).toHaveLength(0);
    expect(queue.decided.map((r) => r.id)).toEqual([id]);
  });
});

describe("readKycDocument", () => {
  it("lets the owner and an admin read, and gives a stranger the same error as a missing id", async () => {
    const { id } = await submit();
    const stranger = (await createUser()).user.id;
    expect((await readKycDocument(db, userId, id, "FRONT")).contentType).toBe("image/png");
    expect((await readKycDocument(db, admin, id, "SELFIE")).size).toBe(12);
    await expect(readKycDocument(db, stranger, id, "FRONT")).rejects.toThrow("Unknown document");
    await expect(readKycDocument(db, userId, "nope", "FRONT")).rejects.toThrow("Unknown document");
    await expect(readKycDocument(db, userId, id, "TOP")).rejects.toThrow("Unknown document");
    await expect(readKycDocument(db, "nobody", id, "FRONT")).rejects.toThrow("Unknown document");
  });
});
