# Payroll: open questions for CPPMI

Pinta reproduces the June 2026 payroll workbook to the centavo in **legacy** mode (golden test:
`src/modules/payroll/engine/golden.test.ts`, which reads the private employee file and skips when
it is absent). These are the points HR, Payroll and Accounting need to decide before Pinta's
**compliant** mode becomes the method of record. No names or amounts appear here; the details
for each person are in the ADMIN dashboard tasks.

## Contributions and tax

- [ ] **PhilHealth.** The workbook uses `(Basic B + Total basic A) × 4.5% ÷ 2` with no floor or
      ceiling. The 2024 onward premium is 5% of the monthly basic salary (₱10,000 floor,
      ₱100,000 ceiling), split equally. Compliant mode uses 2.5% of A + B basic. Switch, and from
      which cut-off?
- [ ] **Pag-IBIG.** The workbook deducts a flat ₱200 in cut-off A. Compliant mode computes it from
      the table (2% of up to ₱10,000). Keep flat ₱200?
- [ ] **Withholding tax.** The workbook has tax typed by hand in cut-off A only. Compliant mode
      computes it every cut-off from the BIR semi-monthly table (or once in B on the monthly
      table: setting). Which method, and are any employees minimum-wage earners (tax-exempt)?
- [ ] **SSS.** Looked up on A + B gross, deducted in B. Confirm this is the intended split.

## Pay rules

- [ ] **Overtime.** The workbook pays every OT hour at 125%. DOLE rates differ for rest days and
      holidays (169%, 260%, …). Compliant mode uses the day type from timesheets.
- [ ] **Work on a regular holiday.** The workbook pays the holiday hours at 100%. DOLE: 200% when
      worked. Confirm how hours worked on a holiday appear in the attendance sheet.
- [ ] **Monthly-paid staff with holiday or leave hours.** Pinta warns when a monthly employee also
      has holiday or SL/VL hours, since the half-month basic may already include them.
- [ ] **Mid-month rate changes.** Some rates changed between cut-off A and B in June 2026. Confirm
      the effective dates (each person has a `[CONFIRM]` note on the pay profile).
- [ ] **Negative net pay.** The workbook allows a negative net. Compliant mode stops at zero and
      carries the rest to the next cut-off.
- [ ] **Daily-rate divisor** for monthly staff: 261 today (setting); 313 for a 6-day basis.
- [ ] **Minimum wage.** Naic's locality class under Wage Order IVA-23.

## Loans and deductions

- [ ] **Cash advance.** Opening balances come from the Salary Loan sheet after the June 30 pay.
      Pinta stops the instalment at the balance. Confirm the balances.
- [ ] **SSS and Pag-IBIG loans.** End dates or remaining balances for each loan.
- [ ] **Water.** Monthly ₱ amount per person in cut-off B: confirm it is still current.

## 13th month and leave

- [ ] **13th month window.** CPPMI uses December–November (setting). PD 851 counts the calendar
      year. Earlier months' basic pay must be loaded from the workbook if the first Pinta
      13th month is paid this year.
- [ ] **SIL conversion.** Unused service incentive leave converts to cash at year end: which rate
      and which cut-off?

## People

- [ ] Employees on hold (missing pay rate or employee number) are excluded from payroll runs until
      HR completes their records.
- [ ] Real hire dates for every employee (13th-month eligibility, SIL after one year).
