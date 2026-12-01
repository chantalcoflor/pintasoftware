# Go-live checklist

Go live in three waves. Don't start a wave until the one before has run smoothly for a week.

## Before wave 1

- [ ] Production deployed and checked ([deploy.md](../deploy.md)); backups running; one test restore done.
- [ ] Real users created in IT → Users; development logins deactivated; 2FA on for Admin and IT.
- [ ] Company facts confirmed and every `[CONFIRM]` in docs/pinta/PRODUCT.md answered.
- [ ] **Employees**: imported with the Stage 5 importer (Admin → HR → Import), checked against the
      201 files: departments, positions, pay basis and rate, hire dates, government IDs, bank accounts.
- [ ] **Opening leave balances** entered for this year (Admin → Leave → Balances → adjust, with reason "Opening balance").
- [ ] **YTD payroll figures** for the current year loaded (needed for December annualization and BIR 2316) [CONFIRM source and format].
- [ ] **Loans and cash advances**: opening balances on the loan ledger (Admin → Payroll → Loans, "Opening").
- [ ] **Accounting**: opening trial balance posted; open invoices (AR) and bills (AP) entered.
- [ ] **Stock count** entered per warehouse (Engineering → Inventory → Counts).
- [ ] Rate tables checked against each agency's latest circular (Admin → Payroll → Settings). See [updating-rate-tables.md](updating-rate-tables.md).

## Wave 1: Admin and HR (with a parallel payroll)

- [ ] HR uses Pinta for 201 files, leave and attendance from day one.
- [ ] **Parallel payroll for at least two cut-offs**: compute each cut-off in Pinta _and_ the current
      way; reconcile every employee to the centavo (gross, each contribution, tax, loans, net).
      Use the print pack's register and the Excel export. Record differences and their causes.
- [ ] Only after two clean cut-offs: Pinta's payslips become the official ones.
- [ ] Accounting posts payroll from Pinta from the first official cut-off.

## Wave 2: Engineering inbox

- [ ] Website webhooks and the shared mailbox connected; WhatsApp, Messenger, Viber as approved.
- [ ] Canned replies and assignment rules set (Engineering → Inbox → Settings).
- [ ] One week of answering every inquiry from Pinta; check response times in Reports.
- [ ] Quotations, inspections and job orders created only in Pinta.

## Wave 3: applicators on their phones

- [ ] Each applicator signs in once with HR or the leadman, installs Pinta on the home screen, sets
      the kiosk PIN, and tries clock-in, leave and a field report. Hand out the
      [applicator quick start](../guides/applicator-quick-start.md).
- [ ] Kiosk tablet registered at the plant gate (Admin → Attendance → Kiosks).
- [ ] After two cut-offs of phone and kiosk clock-ins, retire the old time records.

## After go-live

- [ ] Weekly: IT checks System health ([ops.md](../ops.md)).
- [ ] Each cut-off: [payroll-day.md](payroll-day.md).
- [ ] Quarterly: test restore; review users and roles; `npm audit`.
