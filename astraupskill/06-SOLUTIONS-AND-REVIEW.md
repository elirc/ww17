# Solutions and review

The strongest review compares the fake’s mutation semantics with SQL’s conditional semantics. A fake that returns the same live object can make an audit claim look correct even when the original status was overwritten. A Prisma adapter that updates globally by id can mutate a foreign tenant before discovering the mistake. Both defects survive shallow happy-path tests. Require a positive create and transition, a foreign tenant negative, a conflict negative, and an exact audit from/to assertion. Then review config versioning and renewal actor attribution as separate concerns with separate evidence.

The cross-tenant playbook read returns null before any write. A valid create starts TODO and records the tenant. Completing an IN_PROGRESS run is valid; moving it back to TODO is rejected by the transition map. A conditional conflict is a normal retry outcome and must not create a second audit. Health weights must total exactly 100, signal types must be unique, and direction must agree with floor and target. Renewal attribution must point to a completed run belonging to the same account and tenant. The trusted actor comes from context even when the input includes another user id. Review the mock and Prisma adapters separately: identical service behavior is insufficient if Prisma still updates globally by id. Inspect the generated query predicate or integration test. Review config writes as a versioned sequence: choose next version, deactivate old active config, create the new config, calculate snapshots from that pinned config, and persist audits as one unit of work. If recalculation becomes asynchronous, model a pending state and versioned reads rather than silently displaying old snapshots under new configuration. The current repository contract documents where transaction scoped work would enter. The final review should check the complete changed files, fresh test output, and explicit database limitations. One finding a careful review of this change should raise: the status-change audit id is built as `` `audit-${playbookRunId}` `` (`playbook-service.ts:85`), so it repeats across transitions of the same run and collides on `AuditLog.id` in PostgreSQL. Use `crypto.randomUUID()`, as `audit-log-service.ts:28` and `health-score-config-service.ts:31` do.


## The conditional update the review keeps pointing at

`src/repositories/prisma/prisma-playbook-repository.ts:104` is where the tenant predicate and the compare-and-set live together. `result.count` of zero is returned as `null` — a conflict, not an error — and the audit row is written only after that check passes.

```ts
  return prisma.$transaction(async (tx) => {
    const existing = await tx.playbookRun.findFirst({
      where: { id: playbookRunId, tenantId: context.tenantId },
    });
    if (!existing) return null;
    const result = await tx.playbookRun.updateMany({
      where: {
        id: playbookRunId,
        tenantId: context.tenantId,
        status: input.expectedStatus ?? existing.status,
      },
      data: {
        status: input.status,
        outcome: input.outcome ?? null,
        completedAt: input.status === "COMPLETED" ? new Date() : null,
      },
    });
    if (!result.count) return null;
```

## Failure drills and review checklist

Reviewers should demand evidence for both the successful publish and every post-write failure boundary, including the mock commit clone.

Review the tenant predicate on reads and writes together with owner/account checks and the trusted audit actor.

## Reviewer focus

A complete solution keeps validation at the HTTP boundary and repeats ownership checks in the service because callers can invoke services without a route. It preserves history by creating versioned configurations instead of overwriting components. It keeps the proposed config pinned during score calculation, uses a transaction for the final writes, and gives the mock adapter a clone-and-commit implementation. Reviewers should ask what happens when the audit insert fails, when two writers race, and when an ID belongs to another tenant.

### Applied exercise

Applied exercise for the solutions: for each solution, find the assertion that would fail if the tenant predicate were dropped from `updateMany`; if you cannot find one, that is the test to add.