import { mkdtemp, copyFile, unlink, rmdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import assert from "node:assert/strict"

// A copy away from node_modules catches imports accidentally missing from the bundle.
const dir = await mkdtemp(join(tmpdir(), "notifications-package-"))
const file = join(dir, "handler.cjs")
await copyFile(".aws-sam/build/NotificationsFunction/handler.js", file)
try {
  const { handler } = await import(pathToFileURL(file).href)
  assert.equal(typeof handler, "function")
  const result = await handler({ routeKey: "GET /notifications", requestContext: {} })
  assert.equal(result.statusCode, 401)
  console.log("Standalone SAM package exports handler and rejects missing authentication")
} finally {
  await unlink(file)
  await rmdir(dir)
}
