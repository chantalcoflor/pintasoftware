# Pinta operations runbook

For IT. Covers backups, the quarterly test restore, secrets and what to watch on
**IT → System health**.

## Backups

Pinta keeps two kinds of data:

| What                         | Where                                      | How it is backed up                                     |
| ---------------------------- | ------------------------------------------ | ------------------------------------------------------- |
| Database (everything else)   | PostgreSQL (`DATABASE_URL`)                | Nightly `pg_dump`, or the host's point-in-time recovery |
| Uploaded files (201, photos) | `STORAGE_DIR` (default `storage/uploads`)  | Nightly copy to object storage                          |

### Option A: the database host's point-in-time recovery (preferred)

If the managed PostgreSQL provider offers point-in-time recovery, turn it on with at least
**[CONFIRM 30 days]** of retention. Note the provider and the retention in the table at the end.

### Option B: nightly `pg_dump`

```bash
npm run db:backup          # writes storage/backups/pinta-<time>.dump and records the time
```

- Needs the PostgreSQL client tools (`pg_dump`) on the same major version as the server.
- `BACKUP_DIR` overrides the folder. Never point it inside the git tree outside `storage/`.
- Schedule it nightly (cron, Task Scheduler, or the host's scheduled jobs), then copy the
  `.dump` file and `STORAGE_DIR` to object storage **[CONFIRM provider and bucket]** with
  server-side encryption. Keep **[CONFIRM 30 daily + 12 monthly]** copies.
- The run sets `ops.lastBackupAt`; **System health** shows it as "Last backup". If it is more
  than 36 hours old, investigate.

Backups contain personal data (RA 10173). Only IT can reach the bucket, access is logged, and
copies past retention are deleted.

## Test restore (every quarter, and after any database upgrade)

1. Create an empty scratch database, never the live one:
   `createdb pinta_restore_test`
2. Restore the newest dump:
   `pg_restore --no-owner --no-privileges --dbname=postgresql://…/pinta_restore_test pinta-<time>.dump`
3. Check the schema is current:
   `DATABASE_URL=postgresql://…/pinta_restore_test npx prisma migrate status` → "Database schema is up to date".
4. Spot-check row counts against live (employees, payroll runs, journal entries, customers):
   `psql …/pinta_restore_test -c 'select count(*) from "Employee"'`
5. Optionally start Pinta against it on another port
   (`DATABASE_URL=… npx next dev -p 3005`) and open one payslip and the trial balance.
6. Drop the scratch database: `dropdb pinta_restore_test`.
7. Record the date, the dump used, the result and who did it in the log below.

| Date | Dump file | Result | Done by |
| ---- | --------- | ------ | ------- |
|      |           |        |         |

## Secrets

- Integration credentials can be entered on **IT → Integrations**. They are stored encrypted
  (AES-256-GCM with `DATA_ENCRYPTION_KEY`) and shown masked. A value set as a server
  environment variable always wins.
- **Rotate webhook secret** issues a new website webhook secret and shows it once. Paste it into
  the website's `CRM_WEBHOOK_SECRET` right away; webhooks fail until both sides match (the
  15-minute re-sync catches up afterwards).
- `DATA_ENCRYPTION_KEY` and `AUTH_SECRET` live only in the host's environment and in the
  password manager **[CONFIRM]**. Losing `DATA_ENCRYPTION_KEY` makes government IDs, bank
  numbers and stored secrets unreadable, and no backup can recover them.

## System health checklist (weekly)

- Database: "OK" and under ~200 ms.
- Background jobs: every job ran within its interval and none failed.
- Queues: no FAILED outbox rows; retry from **Integrations** after fixing the cause.
- Server errors: read new ones; each has a request id that matches the server logs.
- Disk and file storage: below 80% full.

## Data privacy requests (RA 10173)

Log each request on **IT → Data privacy** the day it arrives. "Copy of data" builds a ZIP of
everything Pinta holds about the person (passwords and encrypted fields left out). "Erase"
anonymizes a customer and keeps the accounting records that the law requires. Corrections are
made by HR in the employee's profile, then the request is marked handled.
