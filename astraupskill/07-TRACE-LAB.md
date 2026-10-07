# Trace lab

Use a sequence diagram or a written timeline for the trace. At time zero the caller has a session and tenant. At time one the route validates the body. At time two the service reads the current state. At time three a competing worker may change it. At time four the conditional adapter write either returns one row or zero. At time five the service audits only success. This timeline makes the race concrete and shows why checking tenant after a write is too late. Repeat it for a renewal body that attempts actor impersonation.

Trace a playbook status request from its route contract to `transitionPlaybookRunStatus`. The service reads through a tenant-aware repository, validates the transition, and sends the observed status as a compare-and-set value. The adapter returns null for a lost race. Only after a successful conditional write does the adapter insert the audit row the service built, with the old and new statuses (`prisma-playbook-repository.ts:121-134`); `recordAuditLog` is not used on this path. Trace a health config POST through the schema, the service's snapshot calculation against the proposed config (`health-score-config-service.ts:24-31`), and the single `publishActiveByTenant` transaction that writes config, snapshots and audit. Identify where a version is chosen and whether every snapshot reads the same config. Trace a renewal POST and highlight the moment where `session.user.id` becomes `context.actorUserId`; the body is untrusted input. Before: a repository update by `id` reaches a foreign tenant and is rejected after mutation. After: tenant is in the write predicate and count zero means no mutation. Draw a before/after state table for tenant, status, version, snapshot, actor, and audit. Repeat each trace on the mock adapter and Prisma adapter. The mock can demonstrate decision order and cloning; PostgreSQL is needed for isolation and rollback. Use `rg` to find each symbol and link the result to the actual source. The key question is always which stale or foreign state is rejected before durable change.


## The four statements behind one PATCH

```sql
-- 1. scoped read (findFirst)
SELECT * FROM "PlaybookRun" WHERE id = $1 AND "tenantId" = $2 LIMIT 1;
-- 2. conditional write (updateMany): the tenant and the expected status are both in the WHERE
UPDATE "PlaybookRun" SET status = $3, outcome = $4, "completedAt" = $5 WHERE id = $1 AND "tenantId" = $2 AND status = $6;
-- 3. the audit row, same transaction
INSERT INTO "AuditLog" (...) VALUES (...);
-- 4. the row as the client will see it
SELECT * FROM "PlaybookRun" WHERE id = $1;
```

If statement 2 reports 0 rows, statements 3 and 4 never run and the service receives `null`.

## Failure drills and review checklist

Trace one publish from request validation through score calculation and persistence, recording the tenant and version at every boundary.

Trace the request context into the repository predicate and verify that the audit from/to values describe the detached pre-write row.

## Reviewer focus

Use a trace table with columns for operation, tenant, actor, expected state, rows read, rows written, and audit metadata. Fill it once for a successful playbook transition and once for the losing concurrent request. Repeat for config publication, including proposed version, snapshot config version, active flags, and the audit entity ID. The trace makes it obvious if a query omitted tenantId, if a snapshot was calculated from the previous config, or if a failure left a partial commit.

### Applied exercise

Applied exercise for the trace lab: follow one PATCH from `src/app/api/playbook-runs/[playbookRunId]/status/route.ts` through the service to `updateStatusWithAudit` and the audit row; write the four SQL statements Prisma issues in order (`SELECT` scoped, `UPDATE ... WHERE id AND tenantId AND status`, `INSERT` audit, `SELECT` the row back).