export function testDatabaseUrl() {
  const raw = process.env.TEST_DATABASE_URL
  if (!raw) throw new Error("Set TEST_DATABASE_URL or copy .env.test.example to .env.test")
  const url = new URL(raw)
  if (!["postgresql:", "postgres:"].includes(url.protocol)
    || !["127.0.0.1", "localhost"].includes(url.hostname)
    || url.pathname !== "/notifications_test" || url.search) {
    throw new Error("Tests require a local notifications_test database without URL options")
  }
  return raw
}
