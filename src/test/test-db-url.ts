/** The database every DB integration test runs against. It can never be the dev or production database. */
export function testDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const base = explicit ?? process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set");
  const url = new URL(base);
  if (!explicit) url.pathname = "/primestone_test";
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Refusing to use database "${name}" for tests: the name must end in _test`);
  }
  return url.toString();
}
