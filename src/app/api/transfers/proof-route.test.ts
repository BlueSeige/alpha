import { beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const readProof = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/transfers/queue", () => ({ readProof: (...args: unknown[]) => readProof(...args) }));

import { GET } from "@/app/api/transfers/[id]/proof/route";
import { NotFoundError } from "@/lib/ledger/errors";

const call = (id = "t1") => GET(new Request("http://localhost/api/transfers/t1/proof"), { params: Promise.resolve({ id }) });

beforeEach(() => {
  getSessionUser.mockReset();
  readProof.mockReset();
});

describe("GET /api/transfers/[id]/proof", () => {
  it("needs a signed-in, non-suspended user", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: new Date() });
    expect((await call()).status).toBe(401);
    expect(readProof).not.toHaveBeenCalled();
  });

  it("answers 404 when the proof is missing or not the viewer's", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readProof.mockRejectedValue(new NotFoundError("Unknown transfer"));
    expect((await call()).status).toBe(404);
  });

  it("returns the bytes with headers that stop the browser guessing or caching", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readProof.mockResolvedValue({ name: "slip.png", contentType: "image/png", size: 3, data: new Uint8Array([1, 2, 3]) });
    const response = await call();
    expect(response.status).toBe(200);
    expect(readProof).toHaveBeenCalledWith(expect.anything(), "u", "t1");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBe('inline; filename="slip.png"');
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3]);
  });

  it("does not hide unexpected errors as 404", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readProof.mockRejectedValue(new Error("db down"));
    await expect(call()).rejects.toThrow("db down");
  });
});
