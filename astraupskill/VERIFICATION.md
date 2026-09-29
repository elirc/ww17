# Verification

## Run it yourself

From this project directory, with Node 22.16.x:

```powershell
npm install
npx prisma generate
npm test -- --run --maxWorkers=1 --minWorkers=1
npx tsc --noEmit
```

Expected: one file, `src/tests/platform-behavior.test.ts`, 12 tests passing (13 with the forecast test added in the fix pass). The tests run against the **mock adapter**: `DATA_SOURCE` selects the repository factory (`src/repositories/repository-factory.ts:25`); it is unset by default, which means mock, and only `DATA_SOURCE=prisma` uses PostgreSQL. `tsconfig.json` sets `"incremental": false` so `tsc --noEmit` never writes a `.tsbuildinfo` into the project during checks.

## What is proven, and what is not

- The service and repository contracts are proven by the 12 mock tests: tenant scoping, conditional status updates, audit pairing, validation.
- `next build` proves compilation only.
- The Prisma adapter has **no executed evidence** in this course: no test ran `updateStatusWithAudit` against a database. `src/tests/prisma-integration.test.ts` (added in the fix pass) runs only when `WW17_TEST_DATABASE_URL` points at a disposable PostgreSQL database with the migrations applied; it fires two competing terminal updates and asserts one winner and one audit row. Run it once before trusting the adapter.
