# Testing and debugging

The test runner must be pointed at project tests explicitly because quarantined or copied dependencies can contain their own test files. Use one worker while diagnosing setup failures, and wait for the wrapper to finish before interpreting a record. A passing test file with zero executed tests is not sufficient. Review the log’s test summary, command, cwd, and exit code together. For an adapter parity check, use the same fixture and assertions with DATA_SOURCE changed, then state whether the result is service-level or persistence-level evidence. Keep generated clients and package directories out of delivery manifests.

The existing platform tests exercise route permission, health schema rejection, invalid transitions, and tenant portfolio isolation. Add service tests that prove positive playbook creation and transition, not only rejection. For a conflict test, use a fake whose first conditional update returns a detached updated row and whose second returns null. Assert exactly one audit call and inspect its metadata from and to values. Run the same decision tests with `DATA_SOURCE=mock`; a Prisma adapter test should use a disposable database and verify no foreign-tenant write occurs. Before: count test names in a source file. After: capture the command output and require Vitest’s executed summary. Before: assert `every` over returned rows. After: assert a nonempty result first, then inspect fields. If a type check fails, read both repository implementations because the contract must describe null conflict outcomes. If the UI shows stale scores after a config failure, inspect whether config write, audit, snapshot replacement, and recalculation share a transaction. Unit tests cannot prove rollback or isolation. Keep those limits in evidence, and never reuse an old log as proof of a new run.


## The race test this chapter describes

The "launch independent service calls and assert one winner" test exists: `src/tests/platform-behavior.test.ts:187`. It settles both promises, counts one fulfilled and one rejected, and then re-reads the row instead of trusting the return values.

```ts
  test("serializes competing terminal playbook transitions through the repository boundary", async () => {
    const context = { tenantId: "tenant-acme", actorUserId: "user-csm" };
    const results = await Promise.allSettled([
      transitionPlaybookRunStatus(context, "playbook-northwind-checkin", {
        status: "COMPLETED",
        outcome: "Completed by the first worker.",
      }),
      transitionPlaybookRunStatus(context, "playbook-northwind-checkin", {
        status: "SKIPPED",
        outcome: "Competing worker should lose the compare-and-set.",
      }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const finalRun = await getRepositoryBundle().playbooks.getById(context, "playbook-northwind-checkin");
    expect(finalRun?.status).toBe("COMPLETED");
  });
```

## Failure drills and review checklist

For debugging, inject failures after each publish write and compare active version, snapshot IDs, and audit rows with the pre-call snapshot.

A useful failure test races two terminal requests and then checks both the final row and the audit count without resetting state inside the fake.

## Reviewer focus

A useful test names the invariant before it runs: one active config per tenant, monotonically unique versions, snapshots matching the active component set, and one audit for each committed transition. Failure tests should make the persistence boundary throw after a mutation and then inspect the original rows. Race tests should launch independent service calls with the same expected state and assert one winner. Do not reset the fake inside the throwing callback because that can conceal a broken rollback.

### Applied exercise

Applied exercise for testing: run `npm test -- --run --maxWorkers=1 --minWorkers=1`. Then, in a scratch branch, remove the `(input.expectedStatus && existing.status !== input.expectedStatus)` clause from the mock `updateStatusWithAudit` guard (`mock-repository-factory.ts:217`). Predict which test fails (the race test at `platform-behavior.test.ts:187`), run it, and restore the line.