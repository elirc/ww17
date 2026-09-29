# Core concepts

The state machine is intentionally closed at terminal statuses. This prevents a stale browser from reopening a completed customer success action. Expected status is a concurrency token, while tenant id is an ownership token. Health configuration version is a data lineage token: snapshots should identify which calculation inputs produced them. Renewal attribution is a relational integrity rule across account and playbook records, not merely a string format check. In review, name the token and the layer that enforces it. If a rule is only in UI code, a direct API call can bypass it. If it is only in a service read, a concurrent writer can still violate it without a write predicate.

Tenant scope is a write invariant as well as a read filter. A request context carries `tenantId` and trusted `actorUserId`; repositories must include tenant in every lookup and mutation. Playbook status is a state machine: TODO can move to IN_PROGRESS or SKIPPED, IN_PROGRESS can move to COMPLETED or SKIPPED, and terminal states do not reopen. A compare-and-set write uses the status observed before mutation so two terminal requests cannot both win. Health score components are a set with unique signal types and weights totaling 100. Direction determines whether floor and target ordering is valid. Renewal attribution requires a same-tenant, same-account, completed playbook. Before: trust `input.updatedByUserId` in a renewal upsert. After: write `context.actorUserId`. A mock store must clone returned rows or a service audit can observe a mutated from-state. A database transaction must pin the selected config version through recalculation. These concepts connect authorization, validation, persistence, and audit. Practice by naming the invariant, its enforcement layer, and its evidence for each feature. A route schema catches malformed values, a service checks cross-record policy, and a repository predicate protects stale writes. No single layer can replace the others.


## Failure drills and review checklist

The key concept is a commit boundary: configuration, derived snapshots, and its audit event become visible together or remain unchanged.

Compare-and-set transitions make the expected current status part of the write predicate, so a stale caller cannot overwrite a newer state.

## Reviewer focus

A tenant predicate is a security boundary, while an expected-status predicate is a concurrency boundary. They solve different problems and belong in the same updateMany or equivalent operation. A detached pre-write value is also part of correctness: audit metadata should say IN_PROGRESS to COMPLETED when that was the transition, even if a mutable mock object now says COMPLETED to COMPLETED. Treat returned domain objects as observations, not transaction journals.

### Applied exercise

Applied exercise for the concepts: name the three meanings of `null` in this codebase (a nullable update result meaning "the conditional write lost", an explicit `outcome: null` meaning "cleared", and an absent field meaning "leave it alone") and point at the line that produces each.