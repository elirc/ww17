import { describe, it, expect } from "vitest";

// Runs only against a disposable PostgreSQL database:
//   docker run --rm -d -e POSTGRES_PASSWORD=local-test -p 5432:5432 postgres:18
//   $env:WW17_TEST_DATABASE_URL = "postgresql://postgres:local-test@127.0.0.1:5432/postgres"
//   npx prisma migrate deploy   (with DATABASE_URL set to the same URL)
//   npm test -- --run src/tests/prisma-integration.test.ts
const url = process.env.WW17_TEST_DATABASE_URL;

describe.skipIf(!url)("prisma adapter: competing terminal updates", () => {
  it("lets exactly one of two competing terminal updates win and writes one audit row", async () => {
    process.env.DATABASE_URL = url;
    const { PrismaClient } = await import("@prisma/client");
    const { createPrismaPlaybookRepository } = await import("@/repositories/prisma/prisma-playbook-repository");
    const prisma = new PrismaClient();
    const repo = createPrismaPlaybookRepository(prisma);
    const tenantId = "tenant-it";
    const run = await prisma.playbookRun.create({
      data: { tenantId, accountId: "acct-it", type: "RENEWAL", status: "IN_PROGRESS", ownerUserId: "user-it", dueDate: new Date(), notes: "" } as never,
    });
    const audit = (id: string) => ({ id, tenantId, actorUserId: "user-it", entityType: "PlaybookRun", entityId: run.id, action: "playbook.status", metadata: {}, createdAt: new Date().toISOString() });
    const [a, b] = await Promise.all([
      repo.updateStatusWithAudit({ tenantId, actorUserId: "user-it" }, run.id, { status: "COMPLETED", expectedStatus: "IN_PROGRESS", audit: audit("audit-a") } as never),
      repo.updateStatusWithAudit({ tenantId, actorUserId: "user-it" }, run.id, { status: "CANCELLED", expectedStatus: "IN_PROGRESS", audit: audit("audit-b") } as never),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { entityId: run.id } })).toBe(1);
    await prisma.auditLog.deleteMany({ where: { entityId: run.id } });
    await prisma.playbookRun.delete({ where: { id: run.id } });
    await prisma.$disconnect();
  });
});
