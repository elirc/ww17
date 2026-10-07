# Verification

## Run it yourself

From this project directory, with Node 22.16.x:

```powershell
npm install
npx prisma generate
npm test -- --run --maxWorkers=1 --minWorkers=1
npx tsc --noEmit
```

None of these commands were executed for this course, and no run record is committed in this repo. Reading the test files, the expected result is two files:

- `src/tests/platform-behavior.test.ts`: 13 tests in two `describe` blocks.
- `src/tests/prisma-integration.test.ts`: 1 test, skipped unless `WW17_TEST_DATABASE_URL` is set.

The tests run against the **mock adapter**. `DATA_SOURCE` selects the repository factory (`src/repositories/repository-factory.ts:25`). It is unset by default, which means mock; only `DATA_SOURCE=prisma` uses PostgreSQL. `tsconfig.json` sets `"incremental": false` so `tsc --noEmit` never writes a `.tsbuildinfo` into the project during checks.

## What the tests would prove, and what they cannot

- The mock tests cover tenant scoping, conditional status updates (test at line 187), config version allocation (line 206), trusted actor attribution (line 170), and validation. They do not count audit rows, and the mock store does not enforce unique ids. So they cannot see the repeated status-change audit id at `src/services/playbook-service.ts:85`.
- `next build` proves compilation only.
- The Prisma adapter has **no executed evidence**: nothing has run `updateStatusWithAudit` against a database. `src/tests/prisma-integration.test.ts` runs only when `WW17_TEST_DATABASE_URL` points at a disposable PostgreSQL database with the schema applied. It fires two competing terminal updates and asserts one winner and one audit row. It inserts a `PlaybookRun` for `tenant-it`, `acct-it` and `user-it` without creating those parent rows, so expect to seed them first, or the foreign keys will reject the insert.
