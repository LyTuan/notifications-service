# Notifications API

One AWS Lambda serves the web portal and the internal backoffice through six HTTP API v2 routes. PostgreSQL stores the notifications. This is a reference implementation for a two-hour recruiting exercise.

## Run locally

Use Node.js 24 with npm and a running Docker engine with Compose. No cloud account is needed for the application tests. Run from the directory containing this README.

```sh
npm ci
cp -n .env.test.example .env.test
docker compose up -d --wait postgres
npm run verify
```

The test DB is ephemeral and bound to 127.0.0.1 on port 55432. The test scripts accept a local `notifications_test` database only. The integration suite creates and drops its own random schema. The smoke test calls the JavaScript bundle against the migrated public schema. Run `docker compose down` when done. Restarting the database requires running the migration again.

## Test the HTTP API with Postman

After the local setup above, keep PostgreSQL running and start the loopback server with `npm run postman`. This migrates the test database, rebuilds the bundle, and serves it at `http://127.0.0.1:3000`. Restart the command after code changes. Press Ctrl+C to stop.

Import [Notifications API · Local](postman/Notifications.local.postman_collection.json) in Postman Desktop. Run the entire collection in order, once, with no environment selected. It saves the IDs and cutoff, checks the feed after an edit and a new publication, then deletes its two test records. The 400, 401, 403 and 404 responses are deliberate tests. Expect 14 requests and 26 passing assertions.

For individual requests use Bearer token `local-portal` for the feed and `local-admin` for the admin routes. These are local fixture names. Only the loopback adapter recognizes them. It calls the built handler against PostgreSQL and simulates the API Gateway JWT context. It does not validate real tokens or change the deployed handler. If port 3000 is in use, run `POSTMAN_PORT=3100 npm run postman` and change the collection variable `notificationsLocalUrl` accordingly.

## Exercise the packaged Lambda

Install the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html). Keep the Compose database running. The default target is Linux ARM64. On x86, enable ARM64 emulation or change the target architecture and rebuild for the desired platform.

```sh
export AWS_DEFAULT_REGION=us-east-1
export AWS_EC2_METADATA_DISABLED=true
sam validate --lint
npm run sam:build
node scripts/check-package.mjs
npm run demo:sam
```

The demo uses four local container invocations. A scoped administrator posts one notification, the portal reads it, then the portal fetches again with the returned `fetchedAt`. The demo asserts that its notification is absent on the second fetch and deletes its test item. Rebuild after changes. The first invocation may download the Lambda runtime image.

To inspect a single response, run the command below. The event fixtures simulate claims already verified by API Gateway. They do not exercise actual token verification.

```sh
sam local invoke NotificationsFunction -e events/get.json --env-vars events/env.local.json --docker-network notifications-workshop_default
```

## API contract

| HTTP route | Scope | Response |
| --- | --- | --- |
| GET /notifications?since=2026-01-01T00:00:00.000Z | notifications:read | 200, `{ items, fetchedAt }` |
| GET /admin/notifications | notifications:manage | 200, array ordered newest first |
| POST /admin/notifications | notifications:manage | 201, created item |
| GET /admin/notifications/{id} | notifications:manage | 200, single item |
| PUT /admin/notifications/{id} | notifications:manage | 200, replace all four editable fields |
| DELETE /admin/notifications/{id} | notifications:manage | 204, no response body |

Example POST or PUT body

```json
{
  "severity": "warning",
  "title": "Maintenance",
  "summary": "Brief interruption at 02:00 UTC.",
  "content": "**Save your work** before maintenance."
}
```

The server adds `id` (UUID string), `createdAt` and `updatedAt` (UTC ISO strings). Allowed severities are `info`, `warning` and `critical`. Input is strict. The example limits title, summary and content to 200, 1000 and 50000 characters respectively. Content is Markdown. Preserve whitespace and sanitize rendered HTML in the browser.

Illustrative portal response

```json
{
  "items": [
    {
      "id": "38a6c4e4-74c4-427d-9e77-72e3e7b13b41",
      "severity": "warning",
      "title": "Maintenance",
      "summary": "Brief interruption at 02:00 UTC.",
      "content": "**Save your work** before maintenance.",
      "createdAt": "2026-01-01T00:01:00.000Z",
      "updatedAt": "2026-01-01T00:01:00.000Z"
    }
  ],
  "fetchedAt": "2026-01-01T00:02:00.000Z"
}
```

Invalid requests produce 400, missing JWT context 401, insufficient scope 403, missing items 404, and unexpected errors 500 with a request ID. Authorization at the gateway may reject requests before the handler runs.

## Decisions and limits

- Publish immediately to all users. An initial fetch without `since` returns all existing items. Subsequent requests use the last successful `fetchedAt` per account. ISO timestamps need Z or an explicit offset. URL-encode plus signs. The portal should keep the old cutoff on failure and deduplicate retries by ID.
- The database supplies the upper bound before reading. Select `since < createdAt <= fetchedAt` ordered by creation time and ID. Editing an old item does not announce it again. Deletion is permanent. This is delivery by fetch time, with no cross-device read receipts.
- PostgreSQL supports ID lookups, range queries and a realistic local test database with minimal infrastructure. The expected editorial volume is small. Do not add a silent LIMIT. For larger feeds, freeze the upper bound during keyset pagination and advance the fetch time only after the final page.
- Millisecond ties with a newly inserted item and transactions committing after the read can cause omissions. For guaranteed delivery use a commit-ordered publication stream or per-user acknowledgments. Concurrent edits currently use last writer wins. A retried POST can create a duplicate. Add a unique idempotency key if required.

## Pull requests

`.github/workflows/ci.yml` runs lint, strict type checking, unit tests, build, migration, integration tests on the PostgreSQL service, and a bundle smoke test. `.github/workflows/sam.yml` validates the SAM template, builds the artifact and checks its handler outside the source tree. Both use read-only repository access and require no AWS deployment secrets. Put the project contents at the repository root for GitHub to discover the workflows.

## Before an AWS deployment

This exercise provisions no live infrastructure. The SAM template describes an HTTP API, a JWT authorizer and a Lambda. Supply the actual issuer and audience, browser origins, private subnet IDs, a Lambda security group and an existing Secrets Manager secret ARN. Configure the identity provider to grant only the expected scopes. Restrict invocation to trusted principals and API Gateway. Provision network access to RDS or RDS Proxy. Use a database account restricted to CRUD on the application table and a separate principal to run the SQL migration.

The secret JSON needs a `DATABASE_URL` key with a PostgreSQL URI enforcing TLS certificate and host verification, e.g. `sslmode=verify-full`. CloudFormation resolves the secret into the Lambda environment at deployment. Restrict access to function configuration. [Changing the secret alone does not refresh that environment](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/dynamic-references-secretsmanager.html). For automatic rotation, fetch and cache the secret at runtime with scoped IAM permissions and refresh the pool on rotation.

At most two pool connections are opened per warm environment. Size concurrency against the database connection budget. Test authorization, CORS, VPC, TLS and cold starts in a separate AWS environment before production. Capture duration, failures, throttles and database saturation. Local SAM invocations only test packaged code and simulated events.
