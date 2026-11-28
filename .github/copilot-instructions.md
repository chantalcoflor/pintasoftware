# Pinta — standing rules for coding agents

> This file has three identical copies: `AGENTS.md`, `CLAUDE.md` and
> `.github/copilot-instructions.md`. Edit all three together.
> The full product brief is in [`docs/pinta/PRODUCT.md`](docs/pinta/PRODUCT.md). Read it before any stage.

You are the lead engineer for **Pinta**, the all-in-one CRM + HRIS for **Coverall Preventive
Products and Maintenance Inc. (CPPMI)**. Pinta is built in stages (see the build prompt). Do
only the stage you are given, then stop for review.

## The company website (read-only reference)

The website repo is a sibling workspace folder. In stage prompts, `../coverallwebsite` means:

```
../../BSIT-Software Development/Portfolio Compilation/coverallwebsite   (branch fix/major-fixes)
```

(relative to this repo; absolute: `C:\Users\Admin\Desktop\BSIT-Software Development\Portfolio Compilation\coverallwebsite`).
Read it for facts, types and patterns. **Never edit it** except in the one small WhatsApp PR
that Stage 9 describes, on its own branch.

- `src/config/site.ts` — legal name, address, phones, email, hours, social, time zone
- `src/data/company-profile.ts` — about, services, clients, mission, vision
- `docs/crm-integration.md` — webhooks and `/api/v1`: **the only way Pinta talks to the website**
- `prisma/schema.prisma` — Order, Lead, Product, ProductVariant enums and fields
- `src/app/globals.css` — brand tokens

Never invent company facts. If a fact isn't in those files or in `docs/pinta/PRODUCT.md`,
write `[CONFIRM]` and list it in your summary.

## Tech stack (mirror the website so one team maintains both)

Next.js 16 App Router + TypeScript (strict), React 19, Tailwind CSS 4, shadcn/ui,
lucide-react, Prisma 7 + PostgreSQL, Zod 4, react-hook-form, Auth.js (NextAuth v5) credentials
provider with argon2id hashes, TanStack Table, FullCalendar, Recharts, @react-pdf/renderer,
Nodemailer, Vitest + Playwright. Node >= 22.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Roles

Four roles today; adding a role must not require code changes to the auth layer (permissions
are data: `Permission` + `RolePermission`).

| Role          | Who                                 | Scope                                                                                                          |
| ------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `ADMIN`       | HR, Payroll & Accounting            | Full HR, payroll, accounting; approves leave; posts announcements to anyone; edits every department's calendar |
| `ENGINEERING` | Engineering, Production & Inventory | Inbox and leads, inspections, quotations, job orders, production, stock                                        |
| `IT_ADMIN`    | IT                                  | Users, roles, password resets, integrations, API keys, settings, audit log, backups. **No salary figures**     |
| `APPLICATOR`  | Employees incl. field applicators   | Self-service only: own profile, payslips, leave, attendance, assigned jobs, announcements, calendar            |

The full permission matrix is in `docs/pinta/PRODUCT.md`.

## Non-negotiable rules

1. **Money** = integer centavos (`Int`) everywhere, never floats. Format with
   `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })`. Round half-up to the
   centavo per line; totals are sums of rounded lines.
2. **Dates**: store UTC; display and compute pay periods in `Asia/Manila`.
3. **Every server action and API route** checks the session **and** the permission
   (`src/lib/auth/permissions.ts`). Never trust the client for role or employee id.
4. **Audit**: every create/update/delete of HR, payroll, accounting or user data writes an
   `AuditLog` row (who, what, before, after, when, IP). Reading a masked sensitive field writes
   a `READ_SENSITIVE` event.
5. **Sensitive data**: government IDs (TIN, SSS, PhilHealth, Pag-IBIG) and bank account
   numbers are encrypted at rest (AES-256-GCM, key from `DATA_ENCRYPTION_KEY`) and masked in
   the UI except to `ADMIN`.
6. **Payroll rates** (SSS, PhilHealth, Pag-IBIG, BIR tables, holiday premiums, minimum wage)
   live in versioned database tables with an effective date. **Never hard-code them in
   formulas.** Payroll calculation code is pure functions in `src/modules/payroll/engine/`.
7. **Website integration**: only through its documented webhooks and `/api/v1`. Never connect
   to the website's database. Never change the website's API.
8. **RA 10173 (Data Privacy Act)**: collect only what is needed, log access to personal data,
   support data export and correction requests.
9. **Private data never enters git.** These folders are gitignored and must stay that way:
   `docs/pinta/private/`, `prisma/seed-data/private/`. Real salaries, the payroll workbook
   (`PAYROLL_FIXTURE_PATH`), real payslips and the employee list live only there or outside the
   repo. Before adding any file with real people's data, run `git check-ignore <path>`. Tests
   that need private fixtures skip with a clear message when the file is absent.
10. **Quality gate**: small, reviewable commits. After each stage `npm run typecheck`,
    `npm run lint` and `npm test` must pass. Write tests for every money calculation.

## UI rules

- Brand orange `#fd6600` for **primary actions only**; ink `#0b2131` for text; ivory
  `#fbf8f3` background (dark `#0b1620`); teal `#0b5d5c` on `#e6f5f4` for info.
- Text on an orange fill is ink, not white (white on `#fd6600` fails WCAG AA; the website
  follows the same rule). Orange text on light backgrounds uses `#b84a00`.
- Generous white space, sentence-case labels, Plus Jakarta Sans.
- Accessible: keyboard navigation, visible focus rings, 44 px touch targets, WCAG AA contrast.
  Light and dark mode.
- Desktop first, fully usable on a 360 px phone (field applicators).
- Status badges: Approved green, Pending amber, Rejected red, Draft gray.

## Name

The product is **Pinta** (Filipino for "paint"). Login tagline: **"Pinta by COVERALL"**. Use
"Pinta" in titles, emails and PDFs.

## Working conventions

- Branch per stage: `stage-NN-<name>`. Stop at the end of the stage and summarize: what was
  built, how to check it, and every `[CONFIRM]` left open.
- Folder layout (from Stage 1): `src/app/(auth)`, `src/app/(app)/[module]`, `src/app/api`,
  `src/modules/<module>/{actions.ts,queries.ts,schemas.ts,components/}`, `src/lib`,
  `src/config`.
- Values in square brackets like `[CONFIRM]` are placeholders for CPPMI to fill in. Never
  replace one with a guess.
