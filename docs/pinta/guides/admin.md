# Pinta for Admin (HR, payroll and accounting)

Your home is the **Admin dashboard**: people on leave today, pending requests, the company
calendar, headcount and alerts (probation dates, expiring documents).

![Admin dashboard](img/admin-dashboard.png)

## People (HR)

- **Add an employee**: HR → Employees → Add employee. Five short steps: personal details,
  job, pay (Pinta warns below the minimum wage), government IDs (stored encrypted), and an
  optional Pinta login. New hires get leave balances, an onboarding checklist and a pay profile,
  so they're in the next payroll automatically.
- **201 file**: open the employee; tabs for profile, employment history, documents (upload or
  generate COE and notices), leave, attendance, assets and evaluations.
- **Probation**: evaluations at months 3 and 5; Pinta reminds you before the end date.
- **Separation**: More actions → Separate employee. Pinta creates the clearance checklist
  (one task per unreturned asset), cancels leave after the last day, removes them from job crews,
  pays their last cut-off, and switches the login off after the last working day.
- **Requests**: HR → Employee requests: profile updates, certificates of employment (approving
  generates the COE into the 201 file) and cash advances (approving adds them to the loan ledger).
- **Recruitment**, **Performance**, **Training**, **Safety reports** and **Assets and PPE** are in
  the HR section of the sidebar.

![Employee profile](img/admin-employee.png)

## Leave and attendance

- **Leave**: approve from the dashboard or Leave → Pending. The team calendar shows who's out.
- **Attendance**: timesheets are built every night from clock-ins (phone, kiosk or biometric
  import). Approve them before payroll; decide overtime, official business and missed-punch requests.

## Payroll

Follow the [payroll day checklist](../runbooks/payroll-day.md). In short: start the run, check
hours, add adjustments, compute, read the warnings, approve, print, mark paid, lock. Employees
see their payslips on their phones once you mark the run paid.

![Payroll run](img/admin-payroll.png)

## Accounting

Accounting shows the journal, invoices, bills, payments, expense claims, and reports (trial
balance, income statement, balance sheet, ledger, aging). Payroll and paid website orders post
automatically. Lock a month when it's closed.

## Reports and automations

**Reports** has HR, payroll, sales and operations reports with Excel export and a Monday e-mail.
**Automations** sends reminders and follow-ups for you (e.g. 201 documents expiring in 30 days).
