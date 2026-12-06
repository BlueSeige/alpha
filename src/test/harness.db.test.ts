import { describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";

describe("DB test harness", () => {
  it("runs against the test database, never the dev one", async () => {
    const rows = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    expect(rows[0].name).toBe("primestone_test");
  });

  it("resetDb empties every table", async () => {
    await db.user.create({
      data: { id: "u1", name: "T", email: "t@example.com", firstName: "T", lastName: "U", country: "GB", phone: "+442071234567" },
    });
    await resetDb();
    expect(await db.user.count()).toBe(0);
  });
});
