# Updating contribution and tax tables

SSS, PhilHealth, Pag-IBIG, BIR withholding tables, holiday premiums and minimum wages live in
versioned database tables. Each row has an **effective date**; the payroll engine uses the row in
force at the end of each cut-off, so old payslips keep the old rates. Never edit an old row: add a
new one.

When an agency announces a change (circular, wage order, revenue regulation):

1. Read the official circular and note the effective date and every number.
2. In `prisma/seed/rates.ts` add a **new** constant (e.g. `PHILHEALTH_2027`) with the new values and
   effective date, and add it to `seedRates()` in `prisma/seed.ts` next to the current one (the
   upsert key is agency + effective date, so the old row stays). For a new minimum wage, add the
   wage order to the minimum-wage list with its region and date.
3. Add or update a unit test in `src/modules/payroll/engine/` with an example from the circular
   (contribution for a sample salary). `npm test` must pass.
4. Open a pull request; after review, deploy and run `npm run db:seed` on production (idempotent: it
   only adds the new rows; set `SEED_ALLOW_PROD=1` for that one run).
5. Check Admin → Payroll → Settings: the new row shows with its effective date.
6. Compute the first cut-off after the date in parallel with a manual check for a few employees.

Sources to watch: SSS circulars, PhilHealth advisories, Pag-IBIG circulars, BIR revenue
regulations (TRAIN tables), DOLE holiday advisories, RTWPB Region IV-A wage orders.
