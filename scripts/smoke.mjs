import { readFile } from "node:fs/promises"
import assert from "node:assert/strict"
import { testDatabaseUrl } from "./test-db.mjs"

process.env.DATABASE_URL = testDatabaseUrl()
const { handler } = await import("../dist/handler.js")
const event = JSON.parse(await readFile(new URL("../events/get.json", import.meta.url), "utf8"))
const result = await handler(event)
assert.equal(result.statusCode, 200)
const { items, fetchedAt } = JSON.parse(result.body)
assert.ok(Array.isArray(items))
assert.equal(new Date(fetchedAt).toISOString(), fetchedAt)
console.log("Built Lambda OK", { count: items.length, fetchedAt })
