# SignalDesk upskill course

The goal is to make persistence behavior explainable. For each chapter, begin with a request payload and tenant context, follow the service branch, identify the repository predicate, and list the audit side effect. Treat every returned null as meaningful: it can mean a foreign tenant, a missing record, or a compare-and-set conflict. Those outcomes should become distinct HTTP errors or harmless skips according to the service contract. Keep the learner command portable and avoid private environment values. The source files remain the authority; the prose is a guided reading layer. The course uses concrete account and playbook ids from the staged mock data so exercises can be repeated without customer data.

This course follows tenant scoped customer success work from route boundary to repository write. Read the chapters in order, run the focused Vitest suite (`src/tests/platform-behavior.test.ts`), then run TypeScript. Neither has been executed for this course; see [verification](VERIFICATION.md). The implementation uses both mock and Prisma adapters selected by `DATA_SOURCE`; every invariant must hold in both. Chapters cover playbook transitions, tenant predicates, health score validation and recalculation, renewal attribution, and audit boundaries. Each chapter includes a before/after example, practice prompt, and the actual source location. The mock store is useful for fast service tests but cannot prove SQL transaction durability. A future integration suite should run two competing terminal updates against disposable PostgreSQL and assert one winner and one audit. Learners should record the tenant, actor, entity, expected state, mutation count, and audit outcome for every exercise. Start at [the map](01-CODEBASE-MAP.md), then use [verification](VERIFICATION.md) for portable commands.


## Prerequisites, glossary and pacing

**Prerequisites:** basic Prisma (`findFirst`, `updateMany`, `$transaction`) and the meaning of `where` in an `UPDATE`.

**Glossary.** *Tenant scope*: every query carries `tenantId` so a caller cannot reach another tenant's rows. *Conditional write*: an `UPDATE ... WHERE status = expected` whose row count tells you whether you won. *Audit row*: the record of the change, written in the same transaction. *Mock adapter*: the in-memory repository the tests use (`DATA_SOURCE` unset). *P2002*: Prisma's unique-violation code.

**Pacing:** map 45 min, concepts 60 min, worked change 90 min, testing 60 min, practice 3-4 h, solutions 45 min, trace lab 45 min.

## Failure drills and review checklist

Use the failure-first workflow below as the shared lab setup: seed one tenant, one active config, and two accounts, then record versions, snapshot IDs, and audit count before each publish attempt.

For the playbook lab, issue two status requests with one expected state and inspect the winner, loser conflict, and single audit event.

## Reviewer focus

The lab is intentionally small but complete: a request carries tenant and actor context, validation rejects malformed input, a service checks ownership and transition rules, and a repository owns the conditional write. When reviewing a change, compare the before snapshot with the committed rows rather than trusting a returned object. This habit catches stale references, missing tenant predicates, and audits that describe the post-write state as if it were the previous state.

### Applied exercise

Applied exercise for the index: write the tenant, actor, expected row state and postcondition for the first request you will make when you start the app, before you make it.