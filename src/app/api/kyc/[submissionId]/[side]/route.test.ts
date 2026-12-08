import { beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const readKycDocument = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/kyc/review", () => ({ readKycDocument: (...args: unknown[]) => readKycDocument(...args) }));

import { GET } from "@/app/api/kyc/[submissionId]/[side]/route";
import { NotFoundError } from "@/lib/ledger/errors";

const call = (submissionId = "s1", side = "FRONT") =>
  GET(new Request("http://localhost/api/kyc/s1/FRONT"), { params: Promise.resolve({ submissionId, side }) });

beforeEach(() => {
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

  it("does not hide unexpected errors as 404", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readKycDocument.mockRejectedValue(new Error("db down"));
    await expect(call()).rejects.toThrow("db down");
  });
});
