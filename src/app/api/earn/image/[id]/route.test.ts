import { beforeEach, describe, expect, it, vi } from "vitest";

const readEarnImage = vi.fn();
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/earn/images", () => ({ readEarnImage: (...args: unknown[]) => readEarnImage(...args) }));

import { GET } from "@/app/api/earn/image/[id]/route";

const call = (id: string) => GET(new Request(`http://localhost/api/earn/image/${id}`), { params: Promise.resolve({ id }) });

beforeEach(() => readEarnImage.mockReset());

describe("GET /api/earn/image/[id]", () => {
  it("serves the picture publicly with its verified type, nosniff and an immutable cache", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 1, 2]);
    readEarnImage.mockResolvedValue({ contentType: "image/jpeg", bytes, size: 5 });
    const res = await call("cm1");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(res.headers.get("Content-Length")).toBe("5");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
  });

  it("answers 404 for an unknown id and never caches it", async () => {
    readEarnImage.mockResolvedValue(null);
    const res = await call("missing");
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers 404 for a malformed id without reading anything", async () => {
    expect((await call("../../etc/passwd")).status).toBe(404);
    expect((await call("a".repeat(65))).status).toBe(404);
    expect(readEarnImage).not.toHaveBeenCalled();
  });
});
