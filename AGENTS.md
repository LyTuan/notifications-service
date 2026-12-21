# Notifications service engineering rules

Work from the Git root that contains `template.yaml` and `package.json`. Check `git status --short --branch` before editing. Preserve unrelated changes. Keep the implementation small enough to explain in a two-hour recruiting exercise.

## Architecture

- Keep the portal and backoffice on one TypeScript Lambda, `NotificationsFunction`, behind API Gateway HTTP API v2. Keep the six route keys, scopes and payload version aligned between `template.yaml` and `src/handler.ts`.
- Use Node.js 24, npm and the committed lockfile. Keep TypeScript strict. Use the Lambda event types and validate untrusted values at runtime. Prefer typed fixtures with `satisfies` over assertions that hide missing fields.
- Keep routing, scope checks, body decoding and HTTP errors in `src/handler.ts`. Put Zod schemas in `src/schemas.ts`, queries and row mapping in `src/repository.ts`, and pool configuration in `src/database.ts`.
- Reuse the lazy PostgreSQL pool across warm invocations. Keep request data, identity and feed cursors local to each invocation. Do not run migrations or close the shared pool in the handler.

## API contract

| Route | Required JWT scope | Success |
| --- | --- | --- |
| `GET /notifications` | `notifications:read` | 200 with `{ items, fetchedAt }` |
| `GET /admin/notifications` | `notifications:manage` | 200 with an array, newest first |
| `POST /admin/notifications` | `notifications:manage` | 201 with the created item |
| `GET /admin/notifications/{id}` | `notifications:manage` | 200 with one item |
| `PUT /admin/notifications/{id}` | `notifications:manage` | 200 with the updated item |
| `DELETE /admin/notifications/{id}` | `notifications:manage` | 204 with no body |

- Check scopes from `requestContext.authorizer.jwt.scopes` before querying the database. Enforce authorization at both API Gateway and the handler. Never accept a role supplied in a body or custom header.
- POST and PUT accept exactly `severity`, `title`, `summary` and `content`. PUT replaces all four. Allow only `info`, `warning` and `critical`. Preserve Markdown whitespace. The server owns the UUID `id` and ISO UTC strings `createdAt` and `updatedAt`.
- Decode base64 bodies when flagged. Return 400 for invalid input, 401 for missing authentication, 403 for insufficient scope and 404 for missing records. On unexpected errors return 500 with a request ID. Keep credentials, tokens, raw bodies and SQL details out of logs and error responses.

## Feed and persistence

- Omit `since` on first fetch. Otherwise accept an ISO datetime with `Z` or an explicit offset. Capture `fetchedAt` from PostgreSQL before reading and return it even for an empty feed.
- Apply `since < createdAt <= fetchedAt` and order by `created_at ASC, id ASC`. An edit changes `updatedAt` and preserves `createdAt`. Editing a previously fetched item must not republish it.
- Regression example: fetch A, save the cutoff, edit A and publish B after the cutoff. A fetch with that cutoff must return only B. A row exactly at the lower bound must be excluded.
- A fetch timestamp cannot prove a user read an item. Concurrent commits and millisecond ties can cause omissions. Document these limits. If adding pagination, keep a fixed upper bound and advance the fetch cutoff only after the final page.
- Parameterize SQL values. Keep schema changes in `migrations/`. Both `scripts/migrate.mjs` and `tests/integration.test.ts` currently load `001_notifications.sql` explicitly. Update both paths when introducing another migration.

## Verification

Choose checks that exercise the change. For documentation alone, verify referenced commands and paths. For behavior changes, add a regression test and run the relevant checks below.

1. Run `npm ci` after cloning or changing dependencies. Use `npm run check` for Biome, type checking, Vitest unit tests and the esbuild bundle.
2. For API or persistence changes, run the following from the project root. Use only the local `notifications_test` database. Preserve the isolated schema and the safeguards in `scripts/test-db.mjs`.

   ```sh
   cp -n .env.test.example .env.test
   docker compose up -d --wait postgres
   npm run verify
   ```

   If Docker Hub times out and `postgres:16` is already cached, use `docker compose up -d --wait --pull never postgres`. The test database uses tmpfs. Stopping its container discards its data.
3. For changes to the Lambda entry point, dependencies, routes or packaging, validate and rebuild with SAM. The demo also needs the migrated local database from step 2.

   ```sh
   export AWS_DEFAULT_REGION=us-east-1
   export AWS_EC2_METADATA_DISABLED=true
   sam validate --lint
   npm run sam:build
   node scripts/check-package.mjs
   npm run demo:sam
   ```

   Expect 201, 200, 200 and 204. The second fetch must exclude the created item. The fixtures simulate JWT claims. Local success does not verify live IAM, token validation, networking or RDS connectivity.

## Review and delivery

- Keep `.github/workflows/ci.yml` and `.github/workflows/sam.yml` runnable on pull requests with read-only repository access and no AWS deployment credentials. Keep generated bundles, local environment files and secrets out of Git.
- Update `README.md` and `HUONG-DAN.md` when commands, API behavior or setup change. Report what changed, which checks ran and any remaining limitations. Keep local verification separate from GitHub Actions and AWS deployment results.
