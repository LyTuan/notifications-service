import { expect, it } from "vitest"
import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from "aws-lambda"
import { handler } from "../src/handler"
import { input, since } from "../src/schemas"
import get from "../events/get.json"
import post from "../events/create.json"

const portal = get satisfies Event
const admin = post satisfies Event
const data = JSON.parse(post.body)

it("keeps Markdown whitespace and rejects server-managed fields", () => {
  const content = "    formatted text\n"
  expect(input.parse({ ...data, content }).content).toBe(content)
  for (const key of ["createdAt", "updatedAt", "id"]) {
    expect(input.safeParse({ ...data, [key]: "override" }).success).toBe(false)
  }
})

it.each(["busy", "", "ERROR"])("rejects invalid severity %s", severity => {
  expect(input.safeParse({ ...data, severity }).success).toBe(false)
})

it.each(["2026-02-30T12:00:00Z", "2026-01-01T01:00:00", "not-a-date", ""])(
  "rejects invalid since %s", timestamp => {
    expect(since.safeParse(timestamp).success).toBe(false)
  },
)

it("accepts a first fetch and UTC offsets", () => {
  expect(since.parse(undefined)).toBeUndefined()
  expect(since.safeParse("2026-01-01T10:00:00+07:00").success).toBe(true)
})

it("rejects a malformed body without contacting the database", async () => {
  expect((await handler({ ...admin, body: "{" })).statusCode).toBe(400)
})

it("does not trust the authorization header on its own", async () => {
  const noScopes = structuredClone(portal)
  noScopes.requestContext.authorizer.jwt.scopes = []
  noScopes.headers = { ...noScopes.headers, ...{ authorization: "Bearer fake" } }
  expect((await handler(noScopes)).statusCode).toBe(403)
})

it.each(["GET", "POST", "GET detail", "PUT detail", "DELETE detail"])(
  "denies the read scope on admin %s", async (action) => {
    const [method, detail] = action.split(" ")
    const routeKey = `${method} /admin/notifications${detail ? "/{id}" : ""}`
    expect((await handler({ ...portal, routeKey })).statusCode).toBe(403)
  },
)

it("rejects an unknown route", async () => {
  expect((await handler({ ...admin, routeKey: "PATCH /unknown" })).statusCode).toBe(404)
})
