// Local HTTP adapter only. The deployed Lambda never imports this file.
import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import admin from "../events/create.json" with { type: "json" }
import portal from "../events/get.json" with { type: "json" }
import { testDatabaseUrl } from "./test-db.mjs"

process.env.DATABASE_URL = testDatabaseUrl()
const { handler } = await import("../dist/handler.js")
const identities = new Map([
  ["Bearer local-admin", admin.requestContext.authorizer],
  ["Bearer local-portal", portal.requestContext.authorizer],
])
const port = Number(process.env.POSTMAN_PORT ?? 3000)

async function serve(req, res) {
  const host = req.headers.host
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
    return res.writeHead(403).end()
  }
  const url = new URL(req.url, "http://127.0.0.1")
  const match = /^\/admin\/notifications\/([^/]+)$/.exec(url.pathname)
  const route = match ? "/admin/notifications/{id}" : url.pathname
  const routeKey = `${req.method} ${route}`
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1024 * 1024) return res.writeHead(413).end()
    chunks.push(chunk)
  }
  const context = portal.requestContext
  const result = await handler({
    version: "2.0",
    routeKey,
    rawPath: url.pathname,
    rawQueryString: url.search.slice(1),
    headers: { "content-type": req.headers["content-type"] ?? "" },
    queryStringParameters: Object.fromEntries(url.searchParams),
    pathParameters: match ? { id: match[1] } : undefined,
    body: size ? Buffer.concat(chunks).toString("utf8") : undefined,
    isBase64Encoded: false,
    requestContext: {
      ...context,
      requestId: randomUUID(),
      timeEpoch: Date.now(),
      routeKey,
      http: { ...context.http, method: req.method, path: url.pathname },
      authorizer: identities.get(req.headers.authorization),
    },
  })
  res.writeHead(result.statusCode, result.headers).end(result.body)
}

createServer((req, res) => {
  serve(req, res).catch(error => {
    console.error({ event: "local_http_error", type: error.name })
    if (!res.headersSent) res.writeHead(500)
    res.end()
  })
}).listen(port, "127.0.0.1", () => {
  console.log(`Notifications test API listening at http://127.0.0.1:${port} (Ctrl+C to stop)`)
})
