import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import assert from "node:assert/strict"

const load = async name => JSON.parse(await readFile(`events/${name}.json`, "utf8"))
const create = await load("create")
const portal = await load("get")

function invoke(event, expected) {
  const output = execFileSync("sam", [
    "local", "invoke", "NotificationsFunction",
    "--docker-network", "notifications-workshop_default",
    "--env-vars", "events/env.local.json", "-e", "-",
  ], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    input: JSON.stringify(event),
    env: { ...process.env, SAM_CLI_TELEMETRY: "0", AWS_EC2_METADATA_DISABLED: "true" },
  })
  const result = JSON.parse(output)
  assert.equal(result.statusCode, expected, output)
  console.log(event.routeKey, result.statusCode)
  return result.body && JSON.parse(result.body)
}

const item = invoke(create, 201)
try {
  const first = invoke(portal, 200)
  assert.ok(first.items.some(n => n.id === item.id))
  assert.ok(first.fetchedAt)
  const next = invoke({
    ...portal,
    rawQueryString: `since=${encodeURIComponent(first.fetchedAt)}`,
    queryStringParameters: { since: first.fetchedAt },
  }, 200)
  assert.ok(!next.items.some(n => n.id === item.id))
  console.log("PASS: the item appears once", { id: item.id, nextCount: next.items.length })
} finally {
  const path = `/admin/notifications/${item.id}`
  const routeKey = "DELETE /admin/notifications/{id}"
  const context = create.requestContext
  invoke({
    ...create, body: undefined, routeKey, rawPath: path, pathParameters: { id: item.id },
    requestContext: { ...context, routeKey, http: { ...context.http, method: "DELETE", path } },
  }, 204)
}
