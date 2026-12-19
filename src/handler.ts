import type {
  APIGatewayProxyEventV2WithJWTAuthorizer as Event,
  APIGatewayProxyStructuredResultV2 as Result,
} from "aws-lambda"
import { ZodError } from "zod"
import * as repo from "./repository"
import { id, input, since } from "./schemas"

const feed = "GET /notifications"
const collection = "/admin/notifications"
const item = `${collection}/{id}`
class MalformedJson extends Error {}

function json(statusCode: number, data: unknown) {
  return {
    statusCode,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
    body: JSON.stringify(data),
  }
}

function body(event: Event) {
  const raw = event.body ?? ""
  const decoded = event.isBase64Encoded ? Buffer.from(raw, "base64").toString("utf8") : raw
  let value: unknown
  try {
    value = JSON.parse(decoded)
  } catch {
    throw new MalformedJson()
  }
  return input.parse(value)
}

const missing = () => json(404, { error: "NOT_FOUND" })

async function route(event: Event): Promise<Result> {
  const scopes = event.requestContext.authorizer?.jwt?.scopes
  if (!Array.isArray(scopes)) return json(401, { error: "UNAUTHORIZED" })
  const required = event.routeKey === feed ? "notifications:read" : "notifications:manage"
  if (!scopes.includes(required)) return json(403, { error: "FORBIDDEN" })

  const readId = () => id.parse(event.pathParameters?.id)
  switch (event.routeKey) {
    case feed:
      return json(200, await repo.feed(since.parse(event.queryStringParameters?.since)))
    case `GET ${collection}`:
      return json(200, await repo.list())
    case `POST ${collection}`:
      return json(201, await repo.create(body(event)))
    case `GET ${item}`: {
      const notification = await repo.get(readId())
      return notification ? json(200, notification) : missing()
    }
    case `PUT ${item}`: {
      const notification = await repo.update(readId(), body(event))
      return notification ? json(200, notification) : missing()
    }
    case `DELETE ${item}`:
      return (await repo.remove(readId())) ? { statusCode: 204 } : missing()
    default:
      return missing()
  }
}

export async function handler(event: Event): Promise<Result> {
  try {
    return await route(event)
  } catch (error) {
    if (error instanceof MalformedJson) return json(400, { error: "INVALID_JSON" })
    if (error instanceof ZodError) {
      return json(400, { error: "INVALID_REQUEST", fields: error.issues.map(i => i.path.join(".") || "body") })
    }
    const requestId = event.requestContext.requestId
    console.error({ requestId, route: event.routeKey, type: error instanceof Error ? error.name : "Unknown" })
    return json(500, { error: "INTERNAL_ERROR", requestId })
  }
}
