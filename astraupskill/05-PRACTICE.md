# Practice

For each exercise, write a table with input, tenant, precondition, expected repository call, expected result, and expected audit count. After running the test, compare the table to the log and fixture state. Add a foreign tenant account id to the create case and confirm the account lookup fails before playbook creation. Add a malformed confidence of 101 and a negative amount to the renewal schema and confirm validation fails before service code. Try a terminal transition twice and verify the second call does not create a second audit. These steps turn practice into evidence rather than guesswork.

Exercise one: create a playbook for `acct-northwind` in `tenant-acme`, then attempt the same id from another tenant. Predict one success and one not-found result. Exercise two: transition the known IN_PROGRESS run to COMPLETED, then try TODO. Predict one success, one bad request, and one status audit. Exercise three: model two workers completing the same run with an expected IN_PROGRESS status. Predict one update count and one conflict. Exercise four: submit a health config with weights 40, 40, and 10, then a duplicate signal and reversed floor/target direction. Predict all invalid results. Exercise five: submit a renewal forecast with a completed playbook from another account, then with `updatedByUserId: "attacker"`. Predict rejection in the first case and trusted actor attribution in the second. Write predictions before running the focused tests. Use fixed tenant contexts and dates. Inspect the fake repository arguments and audit calls. Then run the full suite and type check. A good practice result distinguishes not-found, bad-request, and conflict outcomes, and it names the layer enforcing each. Extend a test only with complete fixture fields from `src/lib/domain/models.ts`; do not invent aliases or omit required timestamps.


## Failure drills and review checklist

Practice by submitting two publishes concurrently and then forcing an audit failure; inspect both the version invariant and rollback state.

Practice the race with two callers sharing the same expected status; the loser must receive a conflict and leave no second audit.

## Reviewer focus

For a stronger exercise, add a second tenant with an account and playbook that reuse plausible IDs. Call the adapter directly with the first tenant context and the second tenant ID; the result must be null or a typed conflict and the second tenant row must remain byte-for-byte unchanged. Then submit two config publishes and inspect all versions, active flags, snapshots, and audit rows. Finally send a renewal update with an attacker supplied updatedByUserId and confirm the trusted context wins.

### Applied exercise

Applied exercise for practice: before starting exercise 1, write the tenant, actor, expected row state and postcondition for it in your notes; every exercise here starts from that four-line contract.