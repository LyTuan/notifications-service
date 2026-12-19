import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from "aws-lambda"
import { Pool } from "pg"
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest"
import { testDatabaseUrl } from "../scripts/test-db.mjs"
import { database } from "../src/database"
import { handler } from "../src/handler"
import portal from "../events/get.json"
import admin from "../events/create.json"

// Isolation per run. Never reset the shared public table or use the live DATABASE_URL.
const schema = `test_${randomUUID().replaceAll("-", "")}`
const url = new URL(testDatabaseUrl())
const control = new Pool({ connectionString: url.href })
url.searchParams.set("options", `-c search_path=${schema}`)
process.env.DATABASE_URL = url.href

beforeAll(async () => {
  await control.query(`CREATE SCHEMA ${schema}`)
  await database().query(await readFile("migrations/001_notifications.sql", "utf8"))
})
beforeEach(async () => {
  await database().query(`DELETE FROM ${schema}.notifications`)
})
afterAll(async () => {
  await database().end()
  await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
  await control.end()
})

async function invoke(event: Event, expected = 200) {
  const response = await handler(event)
  expect(response.statusCode).toBe(expected)
  return response.body ? JSON.parse(response.body) : undefined
}
const getFeed = (since: string) => ({ ...portal, queryStringParameters: { since } })
const detail = (method: string, id: string) => ({
  ...admin, routeKey: `${method} /admin/notifications/{id}`, pathParameters: { id },
})

it("creates, lists, fetches, edits and deletes the exact frontend shape", async () => {
  const created = await invoke(admin, 201)
  expect(created).toEqual({
    ...JSON.parse(admin.body), id: expect.any(String),
    createdAt: expect.any(String), updatedAt: expect.any(String),
  })
  expect(created.createdAt).toBe(created.updatedAt)
  expect(new Date(created.createdAt).toISOString()).toBe(created.createdAt)
  expect(await invoke({ ...admin, routeKey: "GET /admin/notifications" })).toEqual([created])
  expect(await invoke(detail("GET", created.id))).toEqual(created)
  const first = await invoke(portal)
  expect(first.items).toEqual([created])
  const changed = await invoke({
    ...detail("PUT", created.id), body: JSON.stringify({ ...JSON.parse(admin.body), title: "Edited" }),
  })
  expect(changed.createdAt).toBe(created.createdAt)
  expect(changed.title).toBe("Edited")
  expect((await invoke(getFeed(first.fetchedAt))).items).toEqual([])
  expect(await invoke(detail("DELETE", created.id), 204)).toBeUndefined()
  for (const method of ["GET", "PUT", "DELETE"]) await invoke(detail(method, created.id), 404)
  expect((await invoke(portal)).items).toEqual([])
})

it("excludes equal timestamps, supports offsets, and sorts ties by id", async () => {
  const at = "2020-01-01T09:00:00.000Z"
  const timestamps = ["08:59:59", "09:00:00", "09:00:01", "09:00:01"]
  const ids = []
  for (const time of timestamps) {
    const id = randomUUID()
    ids.push(id)
    await database().query(
      `INSERT INTO notifications (id, severity, title, summary, content, created_at)
       VALUES ($1, 'info', 'Example', 'Summary', 'Body', $2)`,
      [id, `2020-01-01T${time}Z`],
    )
  }
  const first = await invoke(getFeed(at))
  const same = await invoke(getFeed("2020-01-01T16:00:00+07:00"))
  expect(first.items.map((n: { id: string }) => n.id)).toEqual(ids.slice(2).sort())
  expect(same.items).toEqual(first.items)
  expect((await invoke(getFeed(first.fetchedAt))).items).toEqual([])
})

it("reads the next item after an empty fetch, and handles base64 JSON", async () => {
  const empty = await invoke(portal)
  expect(empty.items).toEqual([])
  // Only publish after the millisecond returned by the previous fetch has elapsed.
  await expect.poll(async () => {
    const clock = await database().query(
      "SELECT statement_timestamp()::timestamptz(3) > $1::timestamptz AS ready",
      [empty.fetchedAt],
    )
    return clock.rows[0].ready
  }).toBe(true)
  const created = await invoke({
    ...admin, isBase64Encoded: true, body: Buffer.from(admin.body).toString("base64"),
  }, 201)
  expect((await invoke(getFeed(empty.fetchedAt))).items).toEqual([created])
})

it("returns 400 without writes on invalid input", async () => {
  await invoke(getFeed("not-iso"), 400)
  await invoke(detail("GET", "invalid"), 400)
  await invoke({ ...admin, body: JSON.stringify({ ...JSON.parse(admin.body), severity: "high" }) }, 400)
  expect((await invoke(portal)).items).toEqual([])
})
