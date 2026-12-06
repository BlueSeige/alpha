import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { loadUser, parseOrThrow } from "@/lib/admin/guard";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

beforeEach(resetDb);

describe("loadUser", () => {
  it("returns the user or throws NotFoundError", async () => {
    const { user } = await createUser();
    expect((await loadUser(db, user.id)).email).toBe(user.email);
    await expect(loadUser(db, "nope")).rejects.toThrow(NotFoundError);
  });
});

describe("parseOrThrow", () => {
  it("returns parsed data or throws ValidationError with the first message", () => {
    const schema = z.object({ n: z.string().min(3, "n is too short") });
    expect(parseOrThrow(schema, { n: "abc" })).toEqual({ n: "abc" });
    expect(() => parseOrThrow(schema, { n: "a" })).toThrow(new ValidationError("n is too short"));
  });
});
