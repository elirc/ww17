# Worked change

The before and after examples are intentionally small, but the placement instructions matter. In the contract, nullable update results communicate that a conditional write may lose. In the service, the original record is retained before calling the repository. In the Prisma adapter, `updateMany` is used because its count reports whether the expected row still exists. In the mock adapter, cloning prevents the returned object from sharing identity with the object used to build audit metadata. The same shape lets tests exercise both adapters without pretending a fake proves SQL isolation.

The playbook repair starts with a tenant-scoped read. The service validates that the current status owns a transition, then passes `expectedStatus: existing.status` to the repository. Prisma first confirms tenant ownership and uses `updateMany` with tenant, id, and expected status. A zero count returns null; the service raises a retryable bad request and does not write an audit. The mock adapter performs the same condition and returns a detached post-write snapshot, so audit metadata can preserve the original status. Before: two clients read IN_PROGRESS and both call `update` to COMPLETED. After: one update count is one and the second is zero. Before request `{ status: "COMPLETED", updatedByUserId: "someone-else" }` is accepted as attribution. After the renewal service spreads input but overwrites `updatedByUserId` with `context.actorUserId` immediately before repository persistence. The source locations are [playbook service](../src/services/playbook-service.ts) (lines 84-86) and [Prisma adapter](../src/repositories/prisma/prisma-playbook-repository.ts) (lines 98-154). The implementation remains compatible with the mock path and makes its conflict outcome explicit. The status write and its audit row now share one transaction. The audit object the service passes in has one flaw: its id is `` `audit-${playbookRunId}` `` (`playbook-service.ts:85`), the same for every transition of a run. `AuditLog.id` is the primary key (`prisma/schema.prisma:192`), so by reading, a run's second status change in Prisma mode should fail and roll back. The mock store does not enforce the key, so the tests stay green.


## The diff that carries the lesson

Before (the delivered baseline, which is still visible in the twin snapshot `organized-experiment-ww17`; no copy is kept in this repo): the update was **unscoped** and the tenant check ran *after* the write had already committed:

```typescript
    async updateStatus(context, playbookRunId, input) {
      const row = await prisma.playbookRun.update({
        where: { id: playbookRunId },
        data: {
          status: input.status,
          outcome: input.outcome ?? null,
          completedAt: input.status === "COMPLETED" ? new Date() : null,
        },
      });

      if (row.tenantId !== context.tenantId) {
        throw new Error(`Playbook run ${playbookRunId} is outside the tenant scope.`);
      }

```

After (`src/repositories/prisma/prisma-playbook-repository.ts:98`): a tenant-scoped read, a conditional `updateMany` that carries the tenant and the expected status, the audit row in the same transaction, and a `null` result when the conditional write lost:

```typescript
async function updateStatusWithAudit(
  prisma: PrismaClient,
  context: { tenantId: string },
  playbookRunId: string,
  input: UpdatePlaybookStatusInput & { audit?: AuditLog },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.playbookRun.findFirst({ where: { id: playbookRunId, tenantId: context.tenantId } });
    if (!existing) return null;
    const result = await tx.playbookRun.updateMany({ where: { id: playbookRunId, tenantId: context.tenantId, status: input.expectedStatus ?? existing.status }, data: { status: input.status, outcome: input.outcome ?? null, completedAt: input.status === "COMPLETED" ? new Date() : null } });
    if (!result.count) return null;
    if (input.audit) await tx.auditLog.create({ data: { id: input.audit.id, tenantId: context.tenantId, actorUserId: input.audit.actorUserId, entityType: input.audit.entityType, entityId: input.audit.entityId, action: input.audit.action, metadata: input.audit.metadata as Prisma.InputJsonValue, createdAt: new Date(input.audit.createdAt) } });
    const row = await tx.playbookRun.findUnique({ where: { id: playbookRunId } });
    return row ? { id: row.id, tenantId: row.tenantId, accountId: row.accountId, type: row.type, status: row.status, ownerUserId: row.ownerUserId, dueDate: row.dueDate.toISOString(), notes: row.notes, outcome: row.outcome, completedAt: row.completedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() } : null;
```

Read the two `where` clauses side by side. The first version could change another tenant's row and then throw; the second cannot touch a row it should not see, and a stale `expectedStatus` produces `count: 0`, which the service turns into a retryable error rather than a silent overwrite.

## Failure drills and review checklist

In the worked change, pin the proposed components while calculating snapshots, then let one repository operation commit the config, snapshots, and audit.

The worked transition captures the old state before writing and records that detached value beside the new state in the audit metadata.

## Reviewer focus

The worked sequence first loads accounts and the previous configuration, constructs a proposed version, and calculates every account snapshot against that proposal. The repository then deactivates the old configuration, creates the new components, replaces snapshots, and inserts an audit in one commit boundary. In PostgreSQL, a per-tenant version uniqueness constraint turns a simultaneous publish into one successful commit and one retryable conflict instead of silently accepting duplicate version numbers.

### Applied exercise

Applied exercise for the worked change: with the before and after side by side below, write down which request in the before version could change another tenant's row (any PATCH naming a foreign id) and which line in the after version prevents it (`findFirst` scoped by tenant, then `updateMany` scoped again).