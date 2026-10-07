# Practice

For each exercise, first write a table with input, tenant, precondition, expected repository call, expected result, and expected audit count. Then compare it with the code and, where one exists, the test in `src/tests/platform-behavior.test.ts`. The seed data is in `src/repositories/mock/mock-data.ts`: run `playbook-northwind-checkin` starts `IN_PROGRESS` (line 133).

1. **Goal:** Create a playbook for `acct-northwind` in `tenant-acme`, then try the same account id from a `tenant-orbit` context. **Check:** the first call returns `TODO` (test at line 157). The second fails at the tenant-scoped account lookup with `notFound()` (`src/services/playbook-service.ts:37-40`) before any write.

2. **Goal:** Create a playbook in `tenant-acme` with `ownerUserId: "user-orbit-admin"`. **Check:** `playbook-service.ts:42-43` throws `notFound()` because the owner's `tenantId` differs. No test covers this yet, so write one.

3. **Goal:** Move the seed run `IN_PROGRESS -> COMPLETED`, then request `TODO`. **Check:** the first call succeeds. The second throws `badRequest()` with `allowedNextStatuses: []`, because `COMPLETED` is terminal (`playbook-service.ts:21-26`, `:73-82`).

4. **Goal:** Model two workers completing and skipping the same run with expected status `IN_PROGRESS`. **Check:** one gets a row back and the other gets `null`, which becomes a `400` (`playbook-service.ts:86`). The test at line 187 asserts one fulfilled, one rejected, and a final `COMPLETED` state. Extend it to assert exactly one new status-change audit row.

5. **Goal:** On a fresh run, apply `TODO -> IN_PROGRESS` and then `IN_PROGRESS -> COMPLETED`, and predict the audit ids. **Check:** both audits get the id `audit-<runId>` (`playbook-service.ts:85`). The mock accepts the duplicate. In Prisma, the second insert violates `AuditLog.id` (`prisma/schema.prisma:192`) and rolls back the status change. Fix it with `crypto.randomUUID()`.

6. **Goal:** Submit a health config with weights 40, 40 and 10, then one with a duplicate signal, then one with reversed floor and target. **Check:** all three fail `healthScoreConfigSchema` (`src/lib/validation/health-score-schemas.ts:40-46`, `:48-54`, `:56-72`) before service code runs.

7. **Goal:** Submit a renewal forecast with `confidencePercent: 101`, then with `forecastAmount: -1`, then with `updatedByUserId: "attacker"`. **Check:** the first two fail `upsertRenewalForecastSchema` (`src/lib/validation/renewal-schemas.ts:18-19`). The third is stored with `updatedByUserId` set to the session actor (`renewal-forecast-service.ts:63`; test at line 170).

8. **Goal:** Publish two configs concurrently in mock mode, then reason about Prisma mode. **Check:** mock mode gives versions 2 and 3 (test at line 206). In Prisma mode, `@@unique([tenantId, version])` (`schema.prisma:128`) should make one publish fail. Decide whether that failure should be retried or returned as a conflict.

A good practice result distinguishes not-found, bad-request, and conflict outcomes, and names the layer that enforces each. Extend a test only with complete fixture fields from `src/lib/domain/models.ts`; do not invent aliases or omit required timestamps.
