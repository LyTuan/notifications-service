import { readFile } from "node:fs/promises"
import pg from "pg"
import { testDatabaseUrl } from "./test-db.mjs"

const db = new pg.Client({ connectionString: testDatabaseUrl() })
await db.connect()
try {
  await db.query(await readFile(new URL("../migrations/001_notifications.sql", import.meta.url), "utf8"))
  console.log("notifications_test migration OK")
} finally {
  await db.end()
}
