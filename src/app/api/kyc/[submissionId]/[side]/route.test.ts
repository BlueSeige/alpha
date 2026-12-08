import { beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const readKycDocument = vi.fn();
vi.mock("@/lib/session", () => ({
  getSessionUser: () => getSessionUser(),
  adminTwoFactorRequired: () => process.env.ADMIN_REQUIRE_2FA === "true",
}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/kyc/review", () => ({ readKycDocument: (...args: unknown[]) => readKycDocument(...args) }));

import { GET } from "@/app/api/kyc/[submissionId]/[side]/route";
import { NotFoundError } from "@/lib/ledger/errors";

const call = (submissionId = "s1", side = "FRONT") =>
  GET(new Request("http://localhost/api/kyc/s1/FRONT"), { params: Promise.resolve({ submissionId, side }) });

beforeEach(() => {
  vi.unstubAllEnvs();
  getSessionUser.mockReset();
  readKycDocument.mockReset();
});

describe("GET /api/kyc/[submissionId]/[side]", () => {
  it("answers 401 when signed out or suspended, without reading anything", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: new Date() });
    expect((await call()).status).toBe(401);
    expect(readKycDocument).not.toHaveBeenCalled();
  });

  it("answers 404 for another user's or an unknown document", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readKycDocument.mockRejectedValue(new NotFoundError("Unknown document"));
    expect((await call("someone-elses")).status).toBe(404);
  });

  it("passes the viewer, the submission and the side, and sends safe headers", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readKycDocument.mockResolvedValue({ name: "id.png", contentType: "image/png", size: 3, data: new Uint8Array([1, 2, 3]) });
    const response = await call("s9", "SELFIE");
    expect(response.status).toBe(200);
    expect(readKycDocument).toHaveBeenCalledWith(expect.anything(), "u", "s9", "SELFIE");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3]);
  });

  it("answers 403 to an admin without two-factor when ADMIN_REQUIRE_2FA is on, and reads nothing", async () => {
    vi.stubEnv("ADMIN_REQUIRE_2FA", "true");
    getSessionUser.mockResolvedValue({ id: "a", role: "ADMIN", suspendedAt: null, twoFactorEnabled: false });
    const response = await call("someone-elses");
    expect(response.status).toBe(403);
    expect(readKycDocument).not.toHaveBeenCalled();
  });

  it("lets an admin with two-factor, or any admin while the gate is off, read the document", async () => {
    readKycDocument.mockResolvedValue({ name: "id.png", contentType: "image/png", size: 3, data: new Uint8Array([1, 2, 3]) });
    vi.stubEnv("ADMIN_REQUIRE_2FA", "true");
    getSessionUser.mockResolvedValue({ id: "a", role: "ADMIN", suspendedAt: null, twoFactorEnabled: true });
    expect((await call()).status).toBe(200);
    vi.stubEnv("ADMIN_REQUIRE_2FA", "false");
    getSessionUser.mockResolvedValue({ id: "a", role: "ADMIN", suspendedAt: null, twoFactorEnabled: false });
    expect((await call()).status).toBe(200);
  });

  it("does not apply the admin gate to an ordinary user", async () => {
    vi.stubEnv("ADMIN_REQUIRE_2FA", "true");
    getSessionUser.mockResolvedValue({ id: "u", role: "USER", suspendedAt: null, twoFactorEnabled: false });
    readKycDocument.mockResolvedValue({ name: "id.png", contentType: "image/png", size: 3, data: new Uint8Array([1, 2, 3]) });
    expect((await call()).status).toBe(200);
  });

  it("does not hide unexpected errors as 404", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readKycDocument.mockRejectedValue(new Error("db down"));
    await expect(call()).rejects.toThrow("db down");
  });
});
