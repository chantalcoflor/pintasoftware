# Deploying Pinta

For IT and the developer who sets Pinta up. Read with [ops.md](ops.md) (backups) and
[security-review.md](security-review.md).

## Where it runs

| Piece                         | Recommended                                                                        | Alternative                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| App                           | Vercel (same as the website), region `sin1` (Singapore)                            | One VPS with Docker Compose, if CPPMI prefers on-premise [CONFIRM]                |
| Database                      | Managed PostgreSQL 16+ in Singapore (Neon or Supabase) with point-in-time recovery | PostgreSQL on the VPS with nightly `npm run db:backup`                            |
| Files (201 documents, photos) | Object storage (S3-compatible, Singapore) [CONFIRM provider]                       | The VPS disk (`STORAGE_DIR`), backed up nightly                                   |
| E-mail                        | The shared Gmail mailbox (SMTP + IMAP with an app password)                        | Any SMTP/IMAP provider                                                            |
| Scheduled jobs                | Vercel Cron (`vercel.json`) calling `/api/cron/*` with `CRON_SECRET`               | `cron` on the VPS calling the same URLs with `Authorization: Bearer $CRON_SECRET` |

Domain: `pinta.<cppmi-domain>` [CONFIRM], HTTPS only. Pinta sends HSTS in production, so the
domain must stay on HTTPS once live.

> Note: Vercel serverless functions have no persistent disk. Before going live on Vercel,
> switch `writeBlob/readBlob/deleteBlob` in `src/lib/uploads.ts` to object storage [CONFIRM].
> On a VPS the local disk works as is.

## Environments

| Environment                  | Database                                              | Website                                        | Messaging                       |
| ---------------------------- | ----------------------------------------------------- | ---------------------------------------------- | ------------------------------- |
| Preview (every pull request) | Neon branch of staging                                | Website staging                                | Off (no credentials)            |
| Staging                      | Separate database, demo data (`npm run db:seed-demo`) | Website staging (`WEBSITE_API_BASE` = staging) | Meta and Viber **test** numbers |
| Production                   | Production database                                   | www.cppmi…                                     | Live numbers                    |

Never copy production data to staging or preview. For training, use the demo dataset.

## Environment variables

Copy `.env.example` and fill in each section; it documents every variable. Required:
`DATABASE_URL`, `AUTH_SECRET` (32+ random characters), `DATA_ENCRYPTION_KEY` (32 random
bytes, base64), `APP_URL`, `CRON_SECRET`. Everything else is optional: a feature whose
variables are blank is hidden. Integration credentials can also be entered later in
IT → Integrations (stored encrypted; the environment always wins).

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # DATA_ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))" # AUTH_SECRET, CRON_SECRET
```

Keep `DATA_ENCRYPTION_KEY` and `AUTH_SECRET` in the password manager too; see
[runbooks/rotating-secrets.md](runbooks/rotating-secrets.md).

## First deployment

1. Create the database and set `DATABASE_URL`.
2. `npm ci && npm run db:deploy` (applies every migration; verified to rebuild the exact schema
   on an empty database).
3. `npm run db:seed` with the employee file in `prisma/seed-data/private/` (gitignored; copy it
   to the server over a secure channel and delete it afterwards). The seed refuses to run in
   production unless `SEED_ALLOW_PROD=1`.
4. Deploy the app; check `https://pinta.<domain>/api/health` and IT → System health.
5. Sign in with each development login and change every password at once (they're forced to).
   Then create the real users in IT → Users and deactivate the development logins.
6. Turn on 2FA for Admin and IT (IT → Users → Two-factor sign-in).
7. Connect the website: set `CRM_WEBHOOK_URL=https://pinta.<domain>/api/integrations/website/webhook`
   and `CRM_WEBHOOK_SECRET` on the website; create the Pinta API key on the website; test from
   IT → Integrations.
8. Connect WhatsApp, Messenger, Viber and e-mail as described on IT → Integrations.
9. Set up backups ([ops.md](ops.md)) and do one test restore before go-live.

## Updates

`git pull`, `npm ci`, `npm run db:deploy`, deploy. Migrations only add or change; take a
backup before any release that has a migration. Never run `prisma migrate dev` against a shared
or production database.

## Go-live order

Follow [runbooks/go-live-checklist.md](runbooks/go-live-checklist.md): Admin and HR first with a
parallel payroll for at least two cut-offs, then the Engineering inbox, then the applicator app.
