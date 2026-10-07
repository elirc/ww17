# Request Lifecycle

Request: List the tenant account portfolio for the dashboard
1. `src/hooks/use-accounts.ts` — fires `GET /api/accounts` with optional `search` and `status` query params
2. `src/app/api/accounts/route.ts:17-19` — declares `accounts:read` and `requireTenant: true`
3. `src/lib/middleware/with-route-contract.ts:45-59` — resolves the session via `getCurrentSessionFromRequest()` and enforces `accounts:read`; only then does the handler parse the query params with `accountListFiltersSchema` (`src/app/api/accounts/route.ts:21-25`)
4. `src/services/account-service.ts` — `listAccountPortfolio()` ensures health snapshots exist and delegates the portfolio read
5. `src/services/health-score-service.ts` — `recalculateTenantHealthScores()` runs first if no snapshots exist yet
6. `src/repositories/mock/mock-repository-factory.ts` or `src/repositories/prisma/prisma-account-repository.ts` — tenant-scoped account and snapshot queries execute
7. Returns `200` with `{ accounts: AccountSummary[] }`

Request: Publish a new health score config version and recalculate scores
1. `src/hooks/use-health-score-config.ts` — fires `POST /api/admin/health-score-config`
2. `src/app/api/admin/health-score-config/route.ts` — receives the config payload
3. `src/lib/middleware/with-route-contract.ts` — verifies the session, enforces `health-config:write`, and runs `healthScoreConfigSchema.parse()`
4. `src/services/health-score-config-service.ts:24-27` — `updateActiveHealthScoreConfig()` loads the tenant's accounts and the current active config in parallel
5. `health-score-config-service.ts:28-30` — builds a `predicted` config (`version: previous.version + 1`, the new components) and scores every account against it with `calculateHealthSnapshot()` from `src/lib/scoring/health-score-engine.ts`, before anything is saved
6. `health-score-config-service.ts:31` — builds one `health_score_config.updated` audit object. It does not go through `recordAuditLog()`, and no separate recalculation audit is written on this path
7. `healthScoreConfigs.publishActiveByTenant()` — mock `mock-repository-factory.ts:165-179`, Prisma `prisma-health-config-repository.ts:100-158`. In one transaction: read the latest version, deactivate, create the new config, replace all tenant snapshots, write the audit row
8. Returns `200` with `{ config, snapshots }`. The audit's `entityId` is rewritten to the real config id by the adapter (`prisma-health-config-repository.ts:151`), but the snapshots were computed against the predicted version number

Request: Complete a playbook run
1. `src/hooks/use-account-detail.ts` — fires `PATCH /api/playbook-runs/[playbookRunId]/status`
2. `src/app/api/playbook-runs/[playbookRunId]/status/route.ts` — receives the transition request
3. `src/lib/middleware/with-route-contract.ts` — verifies the session, enforces `playbooks:write`, and parses the body with `updatePlaybookStatusSchema`
4. `src/services/playbook-service.ts` — `transitionPlaybookRunStatus()` loads the current run and checks the allowed transition map
5. `src/repositories/mock/mock-repository-factory.ts` or `src/repositories/prisma/prisma-playbook-repository.ts` — updates the tenant-scoped playbook record
6. `src/services/audit-log-service.ts` — records `playbook_run.status_changed`
7. Returns `200` with `{ playbookRun }`

Request: Reject a leadership user trying to update the health score config
1. `src/app/api/admin/health-score-config/route.ts` — receives `POST /api/admin/health-score-config`
2. `src/lib/middleware/with-route-contract.ts` — resolves the session with `getCurrentSessionFromRequest()`
3. `src/lib/auth/permissions.ts` — `hasPermission()` evaluates the leadership role against `health-config:write`
4. `src/lib/middleware/with-route-contract.ts` — rejects the request before the handler runs
5. Returns `403` with `{ error: { code: "FORBIDDEN", ... } }`

This is the one rejection path the test suite proves end to end: `src/tests/platform-behavior.test.ts:22-87` builds a real `NextRequest` with Jordan's cookie and asserts `403`.

## Where each failure is produced, and what the client actually sees

The wrapper's `try` covers session lookup, RBAC, the tenant check and body parsing, but the handler call on `src/lib/middleware/with-route-contract.ts:65` is `return handler(...)` without `await`. An `async` function that returns a rejected promise from inside `try` does not route that rejection through its own `catch`. This was confirmed with a minimal copy of the control flow under `node --test` (`unawaited return lets an async handler's AppError escape the catch`, in the scratch suite described in `docs/learning/testing-rationale.md`).

| Failure | Thrown at | Inside `try` before line 65? | Result |
| --- | --- | --- | --- |
| No cookie, or an unknown or expired token, on a permissioned route | `with-route-contract.ts:49` | yes | `401 UNAUTHORIZED` JSON |
| Role lacks permission | `with-route-contract.ts:53` | yes | `403 FORBIDDEN` JSON |
| Session without tenant | `with-route-contract.ts:58` | yes | `400 BAD_REQUEST` JSON |
| Body fails Zod | `with-route-contract.ts:62` | yes | `400 VALIDATION_ERROR` JSON with `flatten()` details |
| Body is not JSON | `request.json()` at line 62 | yes | `500 INTERNAL_SERVER_ERROR` JSON. Arguably should be 400 |
| `?status=bogus` on `GET /api/accounts` | `accounts/route.ts:22` | no, inside handler | Escapes the wrapper and becomes a Next.js unhandled error (500 without the envelope) |
| Account not found | `account-service.ts:40`, `playbook-service.ts:40`, `renewal-forecast-service.ts:39` | no | Escapes, not the intended `404` |
| Playbook owner outside the tenant | `playbook-service.ts:43` | no | Escapes, not `404` |
| Playbook not found | `playbook-service.ts:69`, `renewal-forecast-service.ts:49` | no | Escapes, not `404` |
| Unknown status or invalid transition | `playbook-service.ts:72`, `:75-81` | no | Escapes, not `400` |
| Lost a concurrent status change | `playbook-service.ts:86` | no | Escapes, not `400` |
| Attribution rule broken | `renewal-forecast-service.ts:55,59` | no | Escapes, not `400` |
| Wrong password at login | `session.ts:80` | no | Escapes, not `401` |
| Tenant missing for config | `mock-repository-factory.ts:141`, `prisma-health-config-repository.ts:27` | no | Plain `Error`, a 500 either way |

On the client, `apiFetch()` calls `response.json()` before checking `response.ok` (`src/lib/http/api-client.ts:24,36`). If the 500 body is not JSON, the parse itself throws, so the UI shows a JSON syntax error instead of the domain message. The escaped cases were not run through a live Next.js server for this doc (no dependencies are installed); the claim rests on the JavaScript semantics demonstrated in the scratch test and on reading the code. The one-word fix is `return await handler(...)`.

Why the existing tests do not notice: the transition test calls `transitionPlaybookRunStatus()` directly (`platform-behavior.test.ts:126-143`) and checks the thrown `AppError`, which is correct at the service level. The only test that goes through `withRouteContract()` fails before the handler runs.

## Request: Create a playbook run

1. `src/components/account-detail-panel.tsx:180-190` — submits `type`, `dueDate`, `notes`, and `ownerUserId: sessionUserId`
2. `src/hooks/use-account-detail.ts:44-61` — `createPlaybookMutation` fires `POST /api/accounts/[accountId]/playbook-runs`
3. `src/app/api/accounts/[accountId]/playbook-runs/route.ts:17-20` — `playbooks:write`, `requireTenant`, `createPlaybookRunSchema`
4. `src/lib/validation/account-schemas.ts:20-25` — `dueDate` must be an ISO datetime, `notes` 5 to 500 characters
5. `route.ts:22-31` — merges the path `accountId` into the body, so a body-supplied `accountId` is overwritten
6. `src/services/playbook-service.ts:36-41` — tenant-scoped account lookup
7. `playbook-service.ts:42-43` — loads `ownerUserId` with the global `users.getById()` and throws `notFound()` unless the owner belongs to `context.tenantId`
8. `src/repositories/*` `playbooks.create()` — status is always `TODO` (mock line 191, Prisma line 47)
9. `playbook-service.ts:47-55` — audit `playbook_run.created`
10. Returns `201` with `{ playbookRun }` (`route.ts:34`)

## Request: Run the recalculation job

1. `src/hooks/use-health-score-config.ts:48-59` — `recalculateMutation` fires `POST /api/admin/jobs/recalculate-health`
2. `src/app/api/admin/jobs/recalculate-health/route.ts:16-19` — `jobs:run`, so only `PLATFORM_ADMIN` and `ORG_ADMIN`
3. `src/jobs/recalculate-tenant-health-scores.ts:15-17` — `runRecalculateHealthJob()` delegates directly
4. `src/services/health-score-service.ts:17-38` — loads accounts and active config in parallel, scores, replaces, audits
5. Returns `200` with `{ success: true, snapshotCount }` (`route.ts:25-28`)

The job runs synchronously inside the request. The "queue-ready" wrapper has no queue, no idempotency key, and no lock, so two clicks run two full recalculations.

## Concurrency notes

- **Playbook transitions:** `transitionPlaybookRunStatus()` reads the run (`playbook-service.ts:66`), checks `allowedTransitions` (lines 72-82), then calls `updateStatusWithAudit()` with `expectedStatus: existing.status` (lines 84-85). The Prisma write is `updateMany({ where: { id, tenantId, status: expectedStatus } })`, and the audit row is written in the same transaction (`prisma-playbook-repository.ts:104-134`). When two PATCHes race from `IN_PROGRESS`, the loser gets `null` back and a `400` "changed before status update" (line 86), with no audit row. The scratch reproduction described in `testing-rationale.md` (two audits, final status `SKIPPED`) was run against the earlier unconditional write. The mock-mode test `serializes competing terminal playbook transitions through the repository boundary` (`platform-behavior.test.ts:187-204`) now pins the fixed behavior.
- **Playbook audit id:** the service gives every status-change audit the same id, `` `audit-${playbookRunId}` `` (`playbook-service.ts:85`), and `AuditLog.id` is the primary key (`schema.prisma:192`). By reading, a second transition on the same run in Prisma mode (`TODO -> IN_PROGRESS`, then `IN_PROGRESS -> COMPLETED`) violates that key, and its transaction rolls back. The mock store does not enforce unique ids, so no test catches this. `recordAuditLog()` uses `crypto.randomUUID()` (`audit-log-service.ts:28`), and that is the fix here too. Not executed.
- **Config publish:** Prisma now reads the latest version inside the transaction (`prisma-health-config-repository.ts:102-105`), and `@@unique([tenantId, version])` (`schema.prisma:128`) makes the second of two concurrent publishes fail with a unique-constraint error rather than duplicate version `n+1`. Nothing retries it, and the snapshots it computed outside the transaction are discarded with it.
- **Recalculation:** the `deleteMany`/`createMany` pair is transactional in Prisma (`prisma-account-repository.ts:136-151`), but two concurrent recalculations each compute from their own read of the config, so the survivor depends on commit order.

## Debugging scenarios

**"Invalid transition" shows up in the UI as an unreadable error.**
Where to look: the network tab for the PATCH status code, then `with-route-contract.ts:65`.
Cause: the service's `badRequest()` escaped the wrapper (table above).
Fix: `return await handler(...)`; add a route-level test that drives the PATCH through the wrapper.

**Filtering the portfolio by status returns a 500.**
Where to look: `accounts/route.ts:22-25` and `src/lib/validation/account-schemas.ts:15-18`.
Cause: a value outside `HEALTHY | WATCHLIST | AT_RISK` (for example lowercase) throws a `ZodError` inside the handler, after the wrapper's `try` has been bypassed.
Fix: the same `await`, or parse the query in the wrapper.

**Scores did not change after publishing a config.**
Where to look: the response of `POST /api/admin/health-score-config`, which includes `snapshots`; then the cache invalidation in `use-health-score-config.ts:39-45`.
Cause: if the response has new snapshots, the server is fine and the stale view is client cache. If the POST failed validation, the response is `400 VALIDATION_ERROR`. Check `details.fieldErrors.components` for "Health score weights must add up to exactly 100." (the issue is raised with `path: ["components"]` at `health-score-schemas.ts:44`). In Zod 3 the `superRefine` only runs once every component passes its per-field rules, so fix per-field errors first.
