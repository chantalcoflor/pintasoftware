# CPPMI payroll method

How CPPMI computes pay today (June 2026 workbook) and how Pinta computes it. The engine is in
`src/modules/payroll/engine/cppmi.ts` (pure functions); rates come from the versioned tables
(`ContributionTable`, `TaxTable`, `PremiumRule`), never from code.

Pinta runs in one of two modes per payroll run:

- **Legacy** reproduces the workbook to the centavo. It exists for the parallel run, so the
  accountant can compare. The golden test (`src/modules/payroll/engine/golden.test.ts`) checks
  every employee's June 2026 cut-offs against it; it reads the private employee file and skips
  when that file is absent.
- **Compliant** (default) uses the 2026 rates and DOLE multipliers. The run screen shows the
  legacy-minus-compliant difference per employee.

Open decisions are in [payroll-open-questions.md](payroll-open-questions.md).

## Pay periods

| Cut-off | Covers                         | Paid                         |
| ------- | ------------------------------ | ---------------------------- |
| A       | 26th of last month to the 10th | 15th                         |
| B       | 11th to 25th                   | 30th (28th/29th in February) |

A pay date on a Sunday or holiday moves to the previous working day. The days are editable
(setting `payroll.cutoffs`).

## Lines, today and in Pinta

| Line                           | Workbook formula                                                               | Cut-off  | Pinta                                          |
| ------------------------------ | ------------------------------------------------------------------------------ | -------- | ---------------------------------------------- |
| Rate per hour                  | Hourly staff: per person. Monthly staff: monthly × 12 ÷ 261 ÷ 8                | —        | Same; 261 is a setting                         |
| Basic salary                   | Hourly: hours × rate. Monthly: half the monthly salary                         | A and B  | Same                                           |
| Allowance                      | Hours × ₱25, ₱12.50 or ₱6.25, or a fixed amount                                | A and B  | Per-employee allowance, per hour or fixed      |
| Overtime                       | OT hours × 1.25 × rate, every day type                                         | A and B  | Legacy: flat 125%. Compliant: DOLE multipliers |
| SL/VL                          | Leave hours × rate                                                             | A and B  | Approved paid leave × rate                     |
| Regular holiday                | Holiday hours × rate (100%); hours worked on the holiday added on top          | A and B  | Unworked 100%, worked 200% (compliant)         |
| Load allowance                 | Fixed amount per cut-off                                                       | A and B  | Recurring earning                              |
| Transpo                        | Attendance column, not on the payslip                                          | A and B  | Own earning line                               |
| Pag-IBIG                       | ₱200 flat                                                                      | A        | Legacy flat; compliant from the table, in A    |
| Withholding tax                | Typed by hand for the few above the threshold                                  | A        | Computed from the BIR table (setting)          |
| SSS                            | Table lookup on A + B gross (allowance and OT included); EE share includes MPF | B        | Same lookup, table versioned                   |
| PhilHealth                     | 4.5% ÷ 2 of B basic + A total basic (with SL/VL and holiday)                   | B        | 2.5% of A + B total basic, floor and ceiling   |
| Cash advance                   | Salary Loan sheet: balance + new advance − salary deduction                    | A and B  | Loan ledger; instalment stops at zero          |
| SSS loan, Pag-IBIG loan, water | Fixed amounts typed in (water and Pag-IBIG loan in B)                          | A or B   | Recurring deductions                           |
| 13th month                     | Monthly basic (with SL/VL and holiday) from December to November ÷ 12          | December | Same December–November window (setting)        |

## Step by step (per employee, per cut-off)

Inputs from the attendance grid: H hours worked, OT overtime hours, HOL regular-holiday hours,
LV paid SL/VL hours, R hourly rate.

1. Basic = H × R (hourly staff), or monthly ÷ 2 (monthly staff, whatever H is).
2. Allowance = H × allowance per hour, or a fixed amount per cut-off.
3. Overtime = OT × 1.25 × R (legacy) or OT × DOLE multiplier by day type (compliant).
4. SL/VL = LV × R.
5. Load = fixed per cut-off.
6. Regular holiday = HOL × R.
7. Gross = 1 + 2 + 3 + 4 + 5 + 6 (+ transpo and adjustments). Total basic = 1 + 4 + 6 (the
   PhilHealth base; never overtime or allowance).
8. Cut-off A deductions: Pag-IBIG, withholding tax, cash-advance and SSS-loan instalments.
9. Cut-off B: month gross = gross A + gross B. SSS = employee share for that bracket.
   PhilHealth legacy = (basic B + total basic A) × 4.5% ÷ 2; compliant = (total basic A + total
   basic B) × 2.5% with the ₱10,000 floor and ₱100,000 ceiling. Plus water and the
   cash-advance, SSS-loan and Pag-IBIG-loan instalments.
10. Ledger: cash-advance balance = previous balance + new advances − instalment; the instalment
    stops at zero.
11. Guards: compliant never lets net pay go below zero (the rest carries to the next cut-off);
    warnings for mid-month rate changes and for monthly staff with holiday or leave hours.
12. Each line is rounded half-up to the centavo; totals are sums of rounded lines.

## Workbook errors Pinta fixes

1. PhilHealth is under-deducted: the formula uses 4.5%, but the 2026 rate is 5% (2.5% each).
2. The PhilHealth base is inconsistent between rows (basic, gross, net or a typed amount).
3. Some payslip cells point at another employee's row, and `#REF!` errors appear in the cut-off
   A payslips and the monthly report.
4. Typed numbers sit in formula columns (a total basic and an employee number).
5. Overtime is always 125%; DOLE pays more on rest days and holidays.
6. Labels drift (a period header a year off; postal code 4110 vs 4100 and an address line that
   differs from the website).
