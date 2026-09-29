# Codebase map

The repository factory is a useful checkpoint because it selects the adapter once and gives services one shape. The mock store is reset before each test, while Prisma receives a generated client from the local schema. Routes should not call Prisma directly. The audit service adds the actor and tenant to every record, which makes the audit trail useful for incident review. When adding a new endpoint, trace authentication, tenant selection, schema parsing, service policy, repository call, and response serialization in that order. Record where a failure can happen before durable state changes.

`src/app/api` contains route contracts and authentication. `src/services` contains business decisions. `src/repositories/contracts.ts` defines the seam shared by Prisma and mock implementations. Playbook creation and status changes live in `src/services/playbook-service.ts`; Prisma persistence is in `src/repositories/prisma/prisma-playbook-repository.ts`, while the mock implementation is in `src/repositories/mock/mock-repository-factory.ts`. Health config writes call `health-score-config-service.ts`, then recalculate snapshots. Renewal writes call `renewal-forecast-service.ts`. Before: an adapter updates by global playbook id and checks tenant after the write. After: tenant id and expected status are part of the write predicate. Before: a client supplies `updatedByUserId`. After: the service replaces it with `context.actorUserId`. Trace with `rg "updateStatus|upsertByAccount|upsertActiveByTenant" src`. The repository factory proves which adapter is live. A map exercise is to open the route, list every service call, then follow each repository method and audit call. This makes the ownership boundary visible and prevents a mock-only repair from masking an unsafe Prisma path. Use the actual imports in tests when making fakes; compile errors are useful contract feedback.


## Failure drills and review checklist

Map the publish path by following tenant context from the route through validation, version selection, snapshot calculation, and the final audit write.

Trace status updates through the tenant-scoped lookup, transition map, compare-and-set write, and audit creation.

## Reviewer focus

Start at the route modules to see authentication and request parsing, then follow the service call into the repository factory. The factory selects mock or Prisma from DATA_SOURCE, so the same service contract must hold in both paths. Account queries feed the scoring engine; the resulting snapshots are passed into publication rather than recalculated after the config row is visible. This ordering prevents readers from observing a version whose derived scores still describe an older set of components.

### Applied exercise

Applied exercise for the map: list every repository method in `src/repositories/prisma/prisma-playbook-repository.ts` and `prisma-health-config-repository.ts` and write, next to each, the tenant predicate it carries (`where: { tenantId: context.tenantId, ... }`). Any method without one is a finding.