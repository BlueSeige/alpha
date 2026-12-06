import { afterEach, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "@/test/test-db-url";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("testDatabaseUrl", () => {
  it("swaps the database name for primestone_test", () => {
    delete process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5440/primestone";
    expect(testDatabaseUrl()).toBe("postgresql://u:p@localhost:5440/primestone_test");
  });

  it("is stable when DATABASE_URL already points at the test database", () => {
    delete process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5440/primestone_test";
    expect(testDatabaseUrl()).toBe("postgresql://u:p@localhost:5440/primestone_test");
  });

  it("honours TEST_DATABASE_URL when it ends in _test", () => {
    process.env.TEST_DATABASE_URL = "postgresql://u:p@db:5432/other_test";
    expect(testDatabaseUrl()).toBe("postgresql://u:p@db:5432/other_test");
  });

  it("refuses a TEST_DATABASE_URL that is not a _test database", () => {
    process.env.TEST_DATABASE_URL = "postgresql://u:p@db:5432/primestone";
    expect(() => testDatabaseUrl()).toThrow(/_test/);
  });
});
