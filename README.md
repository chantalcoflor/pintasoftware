# Pinta

**Pinta by COVERALL** is the all-in-one CRM + HRIS for Coverall Preventive Products and
Maintenance Inc. (CPPMI), Naic, Cavite. It brings HR (201 files, probation, timekeeping, leave),
semi-monthly payroll, light accounting, a unified customer inbox (website, email, WhatsApp,
Messenger, Viber), engineering, production and inventory into one internal web app.

"Pinta" is Filipino for "paint".

## Build progress

Pinta is built in stages; each stage has its own branch (`stage-NN-<name>`), stacked on the
previous one.

| Stage | Scope                                               | Status  |
| ----- | --------------------------------------------------- | ------- |
| 0     | Master context: agent rules, product brief          | ✅ Done |
| 1     | Scaffold, tooling, design system, `/styleguide`     | ✅ Done |
| 2     | Database schema (all modules)                       | ✅ Done |
| 3     | Login, roles, permissions, seed accounts            | ✅ Done |
| 4     | App shell, role dashboards, calendar, announcements | ✅ Done |
| 5     | HR core: employees, probation, 201 files            | ✅ Done |
| 6     | Timekeeping and leave                               | ✅ Done |
| 7     | Semi-monthly payroll engine                         | ✅ Done |
| 7B    | CPPMI's current payroll method, real employees      | ✅ Done |
| 7C    | Payslip PDFs and envelope print pack                | ✅ Done |
| 8     | Accounting (light double-entry)                     | ✅ Done |
| 9     | Website integration and unified inbox               | ✅ Done |
| 10    | Engineering, production and inventory               | ✅ Done |
| 11    | IT admin console                                    | ✅ Done |
| 12    | Applicator self-service PWA                         | ✅ Done |
| 13    | Reports, automations, extras                        | ⏳ Next |
| 14    | Security review, testing, go-live                   | —       |
| 15    | Internal messaging (chats, groups, mentions)        | —       |

## What works so far

- **Sign-in and roles** (Stage 3): Admin, Engineering, IT admin and Employee logins; permissions
  are data, 2FA, lockout, password reset.
- **Dashboards and shell** (Stage 4): role dashboards (Admin's built around the company
  calendar), search (Ctrl+K), quick add, notifications, announcements with read receipts.
- **HR core** (Stage 5): CPPMI's 23 employees, 201 files with encrypted government IDs,
  probation tracking and evaluations, employment changes, separation, documents (COE,
  regularization notices), CSV/Excel import and export, org chart, change requests.
- **Timekeeping and leave** (Stage 6): clock in/out with offline queue, kiosk mode with PINs,
  biometric CSV import, overtime / missed-punch / official-business / schedule-change requests,
  timesheets computed per day, leave filing with live balance preview, half days, approvals,
  team calendar, balances and SIL entitlement.
- **Payroll** (Stages 7, 7B, 7C): semi-monthly runs (cut-off A 26th–10th paid 15th, B 11th–25th
  paid 30th) from timesheets into a spreadsheet-like attendance grid (paste from Excel, Excel
  import), compliant and legacy (CPPMI workbook) methods side by side, golden test that
  reproduces the June 2026 workbook to the centavo, loans and cash-advance ledger, adjustments,
  approve → paid → lock, payslip PDFs (176 × 81 mm, three per A4 sheet with cut lines), ZIP of
  single slips, release sheet, cash breakdown by bills, payroll register, monthly payroll and
  remittance reports, 13th month (December–November window), self-service payslips.
- **Accounting** (Stage 8): light double-entry ledger with an editable chart of accounts;
  payroll approval and payment post themselves; invoices and bills with payments; employee
  expense claims with receipts; remittance tracker (SSS, PhilHealth, Pag-IBIG, BIR 1601-C) with
  deadlines on the calendar; trial balance, income statement, balance sheet, general ledger,
  Excel and CSV exports; month close.
- **Website integration and inbox** (Stage 9): signed website webhooks (verified, idempotent,
  processed after a fast 200) and a 15-minute reconciliation turn website forms and orders
  into customers, leads, conversations and tentative inspections; WhatsApp, Messenger, Viber
  and email (IMAP polling, SMTP threaded replies) channels switch on when their credentials are
  set; three-pane inbox with filters, search, internal notes, canned replies, data-sheet links,
  WhatsApp 24-hour window and templates, assignment rules, first-response SLA in office hours
  with escalation, out-of-hours auto-reply, call and walk-in logging, customer merge; lead
  pipeline (board, list, source report) synced back to the website; website orders with the
  website's own transition rules, payment confirmation, delivery fees, proof-of-payment tasks
  and automatic ledger posting; IT integrations page with outbox retries.
- **Engineering, production and inventory** (Stage 10): site inspections on the calendar with
  a phone-friendly form (surface, checklist, area, photos, on-device customer signature,
  paint-system suggestion from the website's recommendations) and a report PDF; quotations
  from the synced catalog with a coverage helper (area × coats ÷ coverage), service lines,
  price-change reasons, website-matching VAT, Admin approval above the discount limit,
  revisions and a letterhead PDF; accepted quotations win the lead and become job orders with
  crews (leave and double-booking warnings), a Kanban board and crew week, daily field reports
  from applicators' phones (photos, m² per coat, materials issued from truck stock), costing
  against the contract, completion with warranty reminders and invoicing; production formulas,
  batches with QC and lots, and demand-based suggestions; inventory across plant, production and
  trucks with FIFO costing, no negative stock without approval, transfers, adjustments, counts,
  low-stock alerts, and purchase orders (approve, PDF, partial receipts, billing).
- **IT admin console** (Stage 11): users (create with a one-time temporary password, link to an
  employee or not, change role with a second confirmation and an alert to every Admin for
  Admin changes, deactivate, unlock, force password reset, sign out everywhere, require 2FA
  per role); a data-driven role and permission matrix with a diff preview, clone-a-role and
  guards so IT can never grant itself salary or payroll access; integration credentials stored
  encrypted and shown masked (environment variables win), webhook-secret rotation and connection
  tests; system settings; system health (database, every background job's last run, queues,
  storage, disk, last backup, the last 200 server errors with personal data stripped); an audit
  log with filters, highlighted sensitive reads and a CSV export that hides pay figures from IT;
  kiosk device revocation; RA 10173 data-subject requests (employee exports go only to HR and
  the employee, customer exports and anonymization) and a backup and test-restore runbook.
- **Employee phone app** (Stage 12): Pinta installs on a phone (brand-orange icon, opens on the
  employee home) with a service worker that keeps the app shell and visited /me pages for weak
  signal and never stores payslips or API data; an offline banner; English or Filipino
  (next-intl, Filipino wording to be reviewed by CPPMI); home with shortcuts, announcements to
  acknowledge, today's job with Google Maps directions, the crew lead's number and a safety-gear
  check before work; field reports that save as drafts on the phone and send themselves when
  signal returns; payslips with year-to-date totals that ask for the password or kiosk PIN
  before opening, and an annual compensation summary for BIR 2316 from December; COE and cash
  advance requests that HR approves (the COE generates into the 201 file, the advance goes on
  the loan ledger); opt-in phone notifications for leave decisions, payslips, new jobs and
  urgent announcements. Tested on a 360 px screen over throttled 3G.

## Try it (development logins)

After `npm run db:seed`, sign in at `/login` with any of these. The seed also loads a small
**fictional** demo dataset (employees, pending leave) for development; set `SEED_DEMO=0` to skip it. Each account must choose its own
password at first sign-in. Change the domain to CPPMI's real one before go-live.

| Role                               | Login (email or username)                       | Temporary password  | Lands on       |
| ---------------------------------- | ----------------------------------------------- | ------------------- | -------------- |
| Admin (HR, payroll, accounting)    | `admin@pinta.cppmi.local` / `admin`             | `Pinta-Admin-2026!` | `/admin`       |
| Engineering, production, inventory | `engineering@pinta.cppmi.local` / `engineering` | `Pinta-Eng-2026!`   | `/engineering` |
| IT admin                           | `it@pinta.cppmi.local` / `itadmin`              | `Pinta-IT-2026!`    | `/it`          |
| Employee (applicator)              | `applicator@pinta.cppmi.local` / `202437`       | `Pinta-App-2026!`   | `/me`          |

## Brand

The Pinta logo kit lives in `public/brand/` (`pinta-logo-primary.svg`, `pinta-logo-on-dark.svg`,
`pinta-logo-no-tagline.svg`, mono versions, `pinta-mark.svg`, `pinta-app-icon.svg`,
`pinta-favicon.svg`). Drip mark + lowercase wordmark; orange `#FD6600`, ink `#0B2131`.

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · shadcn/ui (Base UI)
· Prisma 7 + PostgreSQL · Zod 4 · Auth.js v5 · TanStack Table · FullCalendar · Recharts ·
@react-pdf/renderer · Nodemailer · Vitest + Playwright. Node 22 or newer.

It mirrors the [CPPMI website](https://github.com/chantalcoflor) stack so one team can maintain
both. Pinta talks to the website only through its signed webhooks and `/api/v1`.

## Set up in 10 steps

1. Install **Node.js 22+** and **Git**.
2. Clone the repo and enter it: `git clone https://github.com/chantalcoflor/pintasoftware.git && cd pintasoftware`.
3. Install dependencies: `npm install` (this also generates the Prisma client).
4. Copy the environment file: `cp .env.example .env.local`.
5. Generate secrets and paste them into `.env.local`:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` once for
   `AUTH_SECRET` and once for `DATA_ENCRYPTION_KEY`. Back up the encryption key separately.
6. Start a local database: `npm run db:start` (Prisma's built-in Postgres) and put the TCP URL
   it prints into `DATABASE_URL`. Keep `DATABASE_POOL_MAX="1"` for this local database.
7. Create the tables: `npm run db:migrate` (from Stage 2).
8. Load seed data and the four sample logins: `npm run db:seed` (from Stage 3).
9. Run the app: `npm run dev` and open <http://localhost:3000> (the styleguide is at
   `/styleguide` in development).
10. Check everything: `npm run typecheck && npm run lint && npm test`; end-to-end tests with
    `npm run test:e2e` (or `E2E_PORT=3001 npm run test:e2e` to reuse a running dev server).

Integrations (website, WhatsApp, Messenger, Viber, email) are optional: leave their variables
blank and those features stay hidden.

## Scripts

| Script                                 | What it does                                            |
| -------------------------------------- | ------------------------------------------------------- |
| `dev` / `build` / `start`              | Next.js dev server, production build, production server |
| `typecheck` / `lint` / `format`        | TypeScript, ESLint, Prettier                            |
| `test` / `test:e2e`                    | Vitest unit tests, Playwright end-to-end tests          |
| `db:start` / `db:stop`                 | Local Prisma Postgres                                   |
| `db:migrate` / `db:seed` / `db:studio` | Migrations, seed data, Prisma Studio                    |

## Project layout

```
src/app/(auth)/        login, password reset, 2FA
src/app/(app)/         signed-in pages per module
src/app/api/           route handlers (webhooks, cron, files)
src/modules/<module>/  actions.ts, queries.ts, schemas.ts, components/
src/lib/               db, env, money, dates, crypto, audit, auth, integrations
src/config/            company facts, roles, navigation
prisma/schema/         one .prisma file per module
docs/pinta/            product brief, ERD (docs/pinta/erd.md), runbooks
```

## Rules that never bend

- Money is integer **centavos**; dates are stored in UTC and computed in **Asia/Manila**.
- Every server action and API route checks the session **and** the permission.
- Government IDs and bank accounts are encrypted (AES-256-GCM) and masked except to Admin.
- Payroll rates live in versioned tables, never in code.
- **Private data never enters git**: `docs/pinta/private/` and `prisma/seed-data/private/` are
  gitignored. Real salaries and payslips stay there.

See [AGENTS.md](AGENTS.md) and [docs/pinta/PRODUCT.md](docs/pinta/PRODUCT.md) for the full rules
and product brief.

---

Internal software for Coverall Preventive Products and Maintenance Inc. Not for public use.
