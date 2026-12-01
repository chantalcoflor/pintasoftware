# Pinta — product brief

All-in-one CRM + HRIS for Coverall Preventive Products and Maintenance Inc. (CPPMI).
Company facts below are copied from the website repo (`coverallwebsite`, branch
`fix/major-fixes`, read 28 Nov 2026). Do not edit them here without updating the source.

> Real employee pay data is **not** in this file. It lives in the gitignored
> `docs/pinta/private/` and `prisma/seed-data/private/` folders.

---

## 1. Company

Source: `src/config/site.ts`, `src/data/company-profile.ts`.

| Field                                        | Value                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| Legal name                                   | Coverall Preventive Products and Maintenance Inc.                               |
| Short name                                   | CPPMI                                                                           |
| Brand                                        | Coverall ("COVERALL" on products)                                               |
| Website tagline                              | "We'll cover everything for you!"                                               |
| Founded                                      | 14 February 2002 (family corporation)                                           |
| Employees                                    | About 100                                                                       |
| Client accounts                              | 200+                                                                            |
| Address                                      | CPPMI Bldg 1, Coverall Compound, Brgy. Calubcob, Naic, Cavite, Philippines 4100 |
| Landlines                                    | (02) 8664-8860 (primary), (02) 8475-4440                                        |
| Mobiles                                      | +63 917 362 4701, +63 916 679 4418, +63 947 576 8450                            |
| Email                                        | coverall.incorporated@gmail.com                                                 |
| Facebook                                     | https://www.facebook.com/coverall.incorporated                                  |
| Instagram                                    | https://www.instagram.com/coverall.incorporated                                 |
| Messenger                                    | https://m.me/coverall.incorporated                                              |
| Viber                                        | +639173624701                                                                   |
| WhatsApp                                     | None yet. Stage 9 adds it. Number: `[CONFIRM]`                                  |
| Office / plant hours                         | Monday to Saturday, 7:00 AM – 4:00 PM (`Mo-Sa 07:00-16:00`)                     |
| Locale / currency / time zone                | `en-PH` / `PHP` / `Asia/Manila`                                                 |
| Company TIN                                  | `[CONFIRM]`                                                                     |
| SSS / PhilHealth / Pag-IBIG employer numbers | `[CONFIRM]`                                                                     |

**Address discrepancy `[CONFIRM]`:** the website uses postal code **4100**. The June 2026
payroll workbook's payslips use **4110**, and one sheet says "Camos Subdivision". Pinta uses
the website's address until CPPMI confirms.

### About

Coverall Preventive Products and Maintenance Inc. is a corporation engaged in manufacturing
and marketing of COVERALL paints, protective/industrial coatings, marine paints, floor
coatings / toppings, grouts, waterproofing products, and other related industrial chemicals.
CPPMI also renders services on paint and waterproofing applications for buildings (walls and
floorings), tanks and steel structures.

CPPMI is a family corporation founded on February 14, 2002. It is currently situated at Naic,
Cavite, with approximately 100 employees, securing over 200 accounts from various companies
and organizations, with protective coatings and maintenance as its bread and butter.

### Mission

- Be innovators that render world class products and services to consumers.
- Constantly evolve through continuous research and development on our products.
- Empower and inspire employees to aim for excellence and maintain a certain level of
  standards through trainings and incentives.

### Vision

Our vision is for a trusted and highly credible services and manufacturing company that
serves our clients with integrity in perfect partnership with quality products and
workmanship.

### Services

Website list: free site inspection; free project quotation; protective & industrial
coatings; marine paints; floor coatings & toppings; grouts; waterproofing; industrial
chemicals.

Application services (company profile):

- **Waterproofing:** metal roof / metal roof gutter; concrete slab; repair of cracks on
  concrete wall; tank lining installation on cistern tank walls; steel gutter.
- **Anti-corrosion:** condenser pipes; goosenecks; ladders.

### Clients (completed projects 2021–2026)

SM Prime Holdings Inc., Robinsons Land Corporation, Monde M.Y. San Corporation, Ginebra San
Miguel Corporation, XRC Mall Developer Inc., Vistamall, Pearl Energy Philippines Operating
Inc., Fast Logistics Corporation, Fast Services Corporation, Decathlon, Anvaya Cove, Aboitiz /
Lima Land, Starmall, Westlake Medical Center, Technopoint Ortigas, The Podium Mall.

### Brand

From `src/app/globals.css`:

| Token                | Value                             | Use                           |
| -------------------- | --------------------------------- | ----------------------------- |
| Orange               | `#fd6600` (hover `#e25a00`)       | Primary actions only (a fill) |
| Orange text on light | `#b84a00`                         | AA-compliant orange text      |
| Ink                  | `#0b2131` (950: `#061521`)        | Text, dark panels             |
| Ivory                | `#fbf8f3`                         | Light background              |
| Teal                 | `#0b5d5c` on `#e6f5f4`            | Info, links, labels           |
| Sand                 | `#f4ede4` / `#e9dfd3` / `#d8cbbb` | Neutrals                      |
| Dark background      | `#0b1620`                         | Pinta dark mode               |

Contrast rule from the website: text on orange is ink (about 5.9:1), never white (about 3:1).
Font: Plus Jakarta Sans.

---

## 2. Product

Pinta is an internal web app, desktop first and fully usable on phones for field applicators.
It combines:

- **HRIS:** employee 201 files, regular vs probationary status, onboarding/offboarding,
  timekeeping, leave, semi-monthly payroll, government contributions and reports.
- **CRM:** one inbox for website inquiries, email, WhatsApp, Messenger and Viber; leads,
  quotations, orders, customers, projects.
- **Operations:** engineering (site inspections, quotations, job orders), production
  (batches), inventory (raw materials and finished goods).
- **Company-wide:** shared calendar, announcements, notifications, audit log.

Name: **Pinta** (Filipino for "paint"). Login tagline: **"Pinta by COVERALL"**.

---

## 3. Roles

Four roles now. Permissions are data (`Permission`, `RolePermission`), so new roles (e.g.
SUPERVISOR, WAREHOUSE) can be added without auth-layer code changes.

| Role          | Who                                    | Home           |
| ------------- | -------------------------------------- | -------------- |
| `ADMIN`       | HR, Payroll & Accounting               | `/admin`       |
| `ENGINEERING` | Engineering, Production & Inventory    | `/engineering` |
| `IT_ADMIN`    | IT (no salary figures)                 | `/it`          |
| `APPLICATOR`  | Employees, including field applicators | `/me`          |

### Permission matrix

✓ = full, R = read, Own = own records only, — = none.

| Area                                  | Admin                                 | Engineering                   | IT Admin            | Applicator                         |
| ------------------------------------- | ------------------------------------- | ----------------------------- | ------------------- | ---------------------------------- |
| Employees and 201 files               | ✓                                     | R (crew list only)            | R (no salary)       | Own                                |
| Payroll, payslips                     | ✓                                     | —                             | —                   | Own payslips                       |
| Accounting                            | ✓                                     | —                             | —                   | —                                  |
| Expense claims                        | ✓ approve, reimburse                  | File own                      | File own            | File own                           |
| Leave approvals                       | ✓                                     | Approve own crew (optional)   | —                   | File own                           |
| Attendance                            | ✓                                     | R (crew)                      | —                   | Own clock in/out                   |
| Announcements                         | ✓ post to all                         | Post to own department        | Post system notices | Read                               |
| Company calendar                      | ✓ edit all departments                | Edit Engineering/Production   | Edit IT             | Read + own leave                   |
| Inbox, leads, quotations              | R                                     | ✓                             | —                   | —                                  |
| Job orders, inspections               | R                                     | ✓                             | —                   | Own assigned jobs                  |
| Production, inventory                 | R + approve large adjustments and POs | ✓                             | —                   | Log materials used on own job      |
| Quotation discounts above the limit   | Approve                               | Up to the limit [CONFIRM 10%] | —                   | —                                  |
| Users, roles, integrations, audit log | R audit log                           | —                             | ✓                   | —                                  |
| Reports                               | ✓ all                                 | Sales and operations          | —                   | —                                  |
| Automations (rule builder)            | ✓                                     | ✓                             | —                   | —                                  |
| Recruitment                           | ✓                                     | —                             | —                   | —                                  |
| Training certificates, incidents      | ✓                                     | R + report incidents          | —                   | Report incidents, own certificates |
| Pinta assistant                       | ✓ (own data scope)                    | ✓ (own data scope)            | ✓ (no salaries)     | —                                  |

### Development seed accounts

Local development only. Every user must change the password at first login. Change the
domain to CPPMI's real one before go-live.

| Role        | Login (email / username)                        | Temporary password  | Lands on       |
| ----------- | ----------------------------------------------- | ------------------- | -------------- |
| Admin       | `admin@pinta.cppmi.local` / `admin`             | `Pinta-Admin-2026!` | `/admin`       |
| Engineering | `engineering@pinta.cppmi.local` / `engineering` | `Pinta-Eng-2026!`   | `/engineering` |
| IT Admin    | `it@pinta.cppmi.local` / `itadmin`              | `Pinta-IT-2026!`    | `/it`          |
| Applicator  | `applicator@pinta.cppmi.local` / `202437`       | `Pinta-App-2026!`   | `/me`          |

---

## 4. Tech stack

Next.js 16 App Router + TypeScript (strict), React 19, Tailwind CSS 4, shadcn/ui,
lucide-react, Prisma 7 + PostgreSQL, Zod 4, react-hook-form, Auth.js (NextAuth v5)
credentials provider with argon2id, TanStack Table, FullCalendar, Recharts,
@react-pdf/renderer, Nodemailer, Vitest + Playwright. Node >= 22.

Website versions at time of writing: next 16.4.6, react 19.3.0, prisma / @prisma/client
^7.10.1, tailwindcss 4.3.3, zod ^4.6.7, nodemailer ^10.6.1.

---

## 5. Website integration contract

Full contract: `coverallwebsite/docs/crm-integration.md` (API version `2026-11-27`). Summary:

### Website → Pinta: signed webhooks

- `POST` with headers `X-CPPMI-Event`, `X-CPPMI-Delivery` (unique id, same on retries) and
  `X-CPPMI-Signature: t=<unix>,v1=<hex>`.
- `v1` = HMAC-SHA256 of `"<t>.<raw body>"` with the shared secret. Verify on raw bytes,
  constant-time compare, reject if older than 300 s.
- Reply 2xx within 15 s. Retries after 1, 5, 30 minutes; at-least-once, so dedupe on `id`.
  Events can arrive out of order: use `updatedAt` or re-fetch.
- Events: `order.created`, `order.paid`, `order.payment_proof_uploaded`,
  `lead.inspection_requested`, `lead.quote_requested`, `lead.dealer_applied` (now "Become an
  Agent"), `lead.contact_received`.
- Website env: `CRM_WEBHOOK_URL`, `CRM_WEBHOOK_SECRET`.

### Pinta → Website: REST `/api/v1`

Bearer keys (`cppmi_…`), 600 requests/minute per key. Scopes: `orders:read`,
`orders:write`, `leads:read`, `leads:write`, `uploads:read`, `catalog:read`,
`catalog:write`, `settings:read`, `settings:write`, `ops`.

| Endpoint                                                                                             | Notes                                                                                    |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /orders`, `GET /orders/{orderNumber}`                                                           | `limit`, `cursor`, `updatedSince`, `status`, `paymentStatus`                             |
| `PATCH /orders/{orderNumber}`                                                                        | `status`, `paymentStatus`, `deliveryFeeCentavos`, `adminNotes`, `note`, `notifyCustomer` |
| `GET /leads`, `GET /leads/{reference}`, `PATCH /leads/{reference}`                                   | Lead status `NEW`, `CONTACTED`, `WON`, `LOST`                                            |
| `GET /uploads/{id}`                                                                                  | Private files; proxy through Pinta                                                       |
| `GET /products`, `PATCH /products/{slug}`, `PATCH /variants[/{sku}]`, `POST /products/{slug}/colors` | Catalog                                                                                  |
| `GET /settings`, `PUT /settings/{key}`                                                               | `bankAccounts`, `minimumOrderCentavos`, `pickup`, `announcement`, `vat`                  |
| `GET /delivery-zones`, `PATCH /delivery-zones/{code}`                                                | PSGC codes                                                                               |
| `GET /ops/outbox`, `POST /ops/outbox`                                                                | Website email/CRM outbox                                                                 |

Errors: `{ "error": { "code", "message" } }`; 400, 401, 403, 404, 409, 422
(`invalid_transition`), 429.

### Order status transitions (enforce the same table in Pinta's UI)

| From                    | Allowed next                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `PENDING_PAYMENT`       | `PAID`, `CONFIRMED`, `CANCELLED`                                                           |
| `PAID`                  | `CONFIRMED`, `PROCESSING`, `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`, `CANCELLED`, `REFUNDED` |
| `CONFIRMED`             | `PROCESSING`, `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`, `COMPLETED`, `CANCELLED`             |
| `PROCESSING`            | `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`, `CANCELLED`                                        |
| `READY_FOR_PICKUP`      | `COMPLETED`, `CANCELLED`                                                                   |
| `OUT_FOR_DELIVERY`      | `COMPLETED`, `CONFIRMED` (failed attempt)                                                  |
| `COMPLETED`             | `REFUNDED`                                                                                 |
| `CANCELLED`, `REFUNDED` | —                                                                                          |

Pick-up orders can't be `OUT_FOR_DELIVERY`; delivery orders can't be `READY_FOR_PICKUP`.

### Website enums (from `prisma/schema.prisma`)

| Enum              | Values                                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `OrderStatus`     | `PENDING_PAYMENT PAID CONFIRMED PROCESSING READY_FOR_PICKUP OUT_FOR_DELIVERY COMPLETED CANCELLED REFUNDED`           |
| `PaymentStatus`   | `UNPAID AWAITING_VERIFICATION PAID FAILED REFUNDED`                                                                  |
| `PaymentMethod`   | `PAYMONGO BANK_TRANSFER COD PAY_ON_PICKUP`                                                                           |
| `FulfillmentType` | `DELIVERY PICKUP`                                                                                                    |
| `CustomerType`    | `HOMEOWNER CONTRACTOR COMPANY DEALER`                                                                                |
| `VatMode`         | `INCLUSIVE EXCLUSIVE` (rate in basis points, 1200 = 12%)                                                             |
| `LeadType`        | `SITE_INSPECTION` (`INS-`), `QUOTATION` (`QUO-`), `DEALER_APPLICATION` (`AGT-`, formerly `DLR-`), `CONTACT` (`MSG-`) |
| `LeadStatus`      | `NEW CONTACTED WON LOST`                                                                                             |
| `VariantKind`     | `STANDARD WHITE BLACK CUSTOM`                                                                                        |
| `UploadKind`      | `PROOF_OF_PAYMENT INSPECTION_PHOTO PRODUCT_IMAGE PROJECT_IMAGE DOCUMENT`                                             |
| `PaintSystemRole` | `SURFACE_PREP SEALER PRIMER INTERMEDIATE TOPCOAT WATERPROOFING`                                                      |

Identifiers: order numbers `CPPMI-YYYYMMDD-NNNN` (Manila date); SKUs
`<code without spaces>-<WHT|BLK|CUS|STD>`, e.g. `C-RP100-WHT`. Phones normalized to
`+639XXXXXXXXX`. Product `coverageSqmPerUnit` is sqm per unit per coat (nullable).

---

## 6. Non-negotiable rules

See `AGENTS.md` (money in centavos, Manila dates, permission checks everywhere, audit log,
encrypted government IDs and bank accounts, versioned payroll rate tables, website only via
webhooks and `/api/v1`, RA 10173, private data never in git, typecheck/lint/test after every
stage).

---

## Appendix A — Payroll rates to seed (as of November 2026)

Seed these into the versioned rate tables. Re-check each against the agency's circular before
the first live run; add a new row with a new effective date when a rate changes.

### Government contributions (monthly)

| Program         | Rate                               | Employee | Employer | Salary base limits                                                                             |
| --------------- | ---------------------------------- | -------- | -------- | ---------------------------------------------------------------------------------------------- |
| SSS             | 15% of Monthly Salary Credit (MSC) | 5%       | 10% + EC | MSC ₱5,000 to ₱35,000 in ₱500 steps; top employee share ₱1,750 (MPF portion above MSC ₱20,000) |
| PhilHealth      | 5% of monthly basic salary         | 2.5%     | 2.5%     | Floor ₱10,000 (₱500 total), ceiling ₱100,000 (₱5,000 total)                                    |
| Pag-IBIG (HDMF) | 2% (employee 1% if pay ≤ ₱1,500)   | 2%       | 2%       | Fund salary capped at ₱10,000, so max ₱200 each (Circular 460)                                 |

### BIR withholding tax, semi-monthly (TRAIN, RR 11-2018 Annex E, effective 1 Jan 2023, in force for 2026)

| Taxable pay per cut-off | Tax to withhold                              |
| ----------------------- | -------------------------------------------- |
| ₱10,417 and below       | ₱0                                           |
| ₱10,417 to ₱16,666      | 15% of the excess over ₱10,417               |
| ₱16,667 to ₱33,332      | ₱937.50 + 20% of the excess over ₱16,667     |
| ₱33,333 to ₱83,332      | ₱4,270.70 + 25% of the excess over ₱33,333   |
| ₱83,333 to ₱333,332     | ₱16,770.70 + 30% of the excess over ₱83,333  |
| ₱333,333 and above      | ₱91,770.70 + 35% of the excess over ₱333,333 |

The monthly table starts at ₱20,833 (0%) and tops out at ₱183,541.80 + 35% over ₱666,667.
Seed the semi-monthly, monthly and annual tables (annual for year-end annualization).

### Pay multipliers (DOLE Labor Code rules)

| Day type                              | First 8 hours | Overtime hour |
| ------------------------------------- | ------------- | ------------- |
| Ordinary working day                  | 100%          | 125%          |
| Rest day                              | 130%          | 169%          |
| Special non-working day               | 130%          | 169%          |
| Special non-working day on a rest day | 150%          | 195%          |
| Regular holiday                       | 200%          | 260%          |
| Regular holiday on a rest day         | 260%          | 338%          |
| Double regular holiday                | 300%          | 390%          |
| Double regular holiday on a rest day  | 390%          | 507%          |
| Special working day                   | 100%          | 125%          |

Night differential: +10% of the applicable hourly rate for 10 PM – 6 AM. Unworked regular
holiday: 100%. Unworked special non-working day: no work, no pay unless company policy says
otherwise.

### Minimum wage (Region IV-A, Cavite)

Wage Order No. IVA-23, effective 26 October 2026: daily minimums ₱550 to ₱645 depending on
sector and locality class. Naic's class and exact rate: `[CONFIRM]`. Payroll warns when anyone
falls below it.

### Other rules

- **13th month pay:** total basic salary for the year ÷ 12, for every rank-and-file employee
  with at least one month of service (probationary included), paid by 24 December. Tax-free up
  to ₱90,000 together with other bonuses. CPPMI's current window is December–November (Stage
  7B).
- **Service incentive leave:** legal minimum 5 paid days a year after one year of service;
  unused days convert to cash. CPPMI grants 14–15 SIL days plus a birthday leave (Stage 7B).
- **Probation:** at most 6 months (Labor Code Art. 296). Past that date with no decision, the
  employee is regular by law.
- **Holidays:** 2026 from Proclamation 1006 (s. 2025); 2027 from Proclamation 1427 (s. 2026).
  `[CONFIRM]` dates against the proclamations.

### Payroll calendar (CPPMI's current practice)

- Cut-off A: 26th of the previous month to the 10th, paid on the 15th.
- Cut-off B: 11th to 25th, paid on the 30th (28th/29th in February).
- Pay date on a Sunday or holiday moves to the previous working day.
- Pag-IBIG and withholding tax deducted in A; SSS and PhilHealth in B.
- Monthly-paid daily-rate divisor: 261 today (setting; 313 for a 6-day basis).

---

## Stage 15: internal messaging (added by request)

Built after Stage 14. Direct messages, group chats and automatic department and company
channels for every user; replies, @mentions, attachments, reactions, edit/delete own
messages, read receipts, unread badges, pinned messages, search, mute, notifications for
mentions and DMs, sharing Pinta records (job orders, quotations, leave) into a chat, and
retention and audit settings under RA 10173.

How it works:

- **Who**: everyone with `chat.use` (every role by default; IT can take it away per role).
- **Conversations**: direct messages (one per pair of people), groups (an owner renames, adds and
  removes; anyone can leave), one channel per department (members follow HR: new hires join,
  transfers move, separated people leave) and a company channel for everyone.
- **Messages**: up to 4,000 characters; replies; @username mentions (and @everyone in groups and
  channels); PDF and image attachments (permission-checked: only the chat's members can open them);
  six reactions; editing and deleting your own message for 24 hours (deleted messages leave a note);
  pinned messages; "Seen by" on your last message; search across your conversations.
- **Notifications**: direct messages and mentions notify (in Pinta and on the phone when push is
  on); @everyone notifies the whole group; muting (8 hours, a week, always) silences everything
  except mentions of you.
- **Sharing records**: job orders, quotations, inspections, leave requests, leads and
  announcements can be shared into a chat as a card. You can only share what you can open, and the
  receiver still needs their own permission to open it. Payslips and 201 files can't be shared.
- **Privacy (RA 10173)**: messages older than IT's retention setting (IT → Settings, 0 = keep) are
  deleted by the daily job; deletions and group changes are audited (message text is not copied
  into the audit log); an employee's data export includes the messages they sent.
- **Updates**: the open chat checks for new messages every few seconds and the header badge every
  30 seconds (no always-on connection needed, so it works on Vercel and on weak signal).

## Open questions for CPPMI (`[CONFIRM]`)

- Pay dates per cut-off, contribution split between cut-offs, tax method (per cut-off or
  trued up in B).
- Work schedule (posted hours Mon–Sat 7 AM–4 PM), lateness grace period, daily-rate factor
  (313 or 261).
- Company leave beyond the law (VL and SL days); whether probationary staff get any.
- Payroll bank and its upload format; biometric device brand and export format.
- Which mobile number is on WhatsApp; whether to apply for a Viber commercial bot.
- Hosting choice and the Pinta subdomain.
- Company TIN and SSS / PhilHealth / Pag-IBIG employer numbers.
- Postal code 4100 vs 4110 and the "Camos Subdivision" address line.
- Naic's minimum-wage locality class.

---

## Engineering decisions

### Sessions (Stage 3)

Auth.js v5's Credentials provider only supports JWT sessions, but Pinta needs database
sessions (8-hour idle timeout, 12-hour absolute limit, 14-day "remember this device",
immediate sign-out of deactivated users, "revoke all sessions"). Pinta therefore keeps the
Auth.js tables (`User`, `Account`, `Session`, `VerificationToken`) and runs its own small
session layer in `src/lib/auth/session.ts`: the cookie `pinta_session` holds a random token
and the database stores only its SHA-256. `src/proxy.ts` (Next 16's renamed middleware) only
does the optimistic "has a cookie" check; every page, server action and route handler calls
`requireUser()` / `requirePermission()`.

### Roles are data

`User.roleKey` references the `Role` table (not the `RoleKey` enum) so IT can clone roles in
Stage 11 without a migration. `src/config/permissions.ts` seeds the matrix; the database is the
source of truth at runtime.
