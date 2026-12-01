/**
 * Run after the suite (global teardown): removes the throwaway test leave and puts the
 * development logins back to "must change password at first sign-in". Local DB only.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { existsSync, readFileSync } from "node:fs";

import { config } from "dotenv";

import { PrismaClient } from "../../src/generated/prisma/client";

import { E2E_ACCOUNTS, E2E_LEAVE_REASON, LOCKOUT_ACCOUNT } from "./accounts";

async function restore() {
  config({ path: [".env.local", ".env"], quiet: true });
  const url = process.env.DATABASE_URL ?? "";
  if (!/localhost|127\.0\.0\.1/.test(url))
    throw new Error("E2E restore only runs against a local database.");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }) });
  try {
    const leaves = await db.leaveRequest.findMany({ where: { reason: E2E_LEAVE_REASON } });
    for (const l of leaves) {
      if (l.status === "APPROVED") {
        await db.leaveBalance.updateMany({
          where: {
            employeeId: l.employeeId,
            leaveTypeId: l.leaveTypeId,
            year: l.startDate.getUTCFullYear(),
          },
          data: { used: { decrement: l.days } },
        });
      }
    }
    await db.leaveRequest.deleteMany({ where: { reason: E2E_LEAVE_REASON } });
    // Records the run created (punches, timesheets, time requests, kiosks, leave).
    const startFile = "tests/e2e/.run-start";
    if (existsSync(startFile)) {
      const since = new Date(readFileSync(startFile, "utf8").trim());
      const created = { createdAt: { gte: since } };
      await db.attendanceLog.deleteMany({ where: created });
      await db.timesheet.deleteMany({ where: created });
      await db.timesheet.updateMany({ where: { updatedAt: { gte: since }, lockedAt: { gte: since } }, data: { lockedAt: null, status: "DRAFT", approvedById: null, approvedAt: null } });
      await db.overtimeRequest.deleteMany({ where: created });
      await db.officialBusiness.deleteMany({ where: created });
      await db.scheduleChange.deleteMany({ where: created });
      await db.punchCorrection.deleteMany({ where: created });
      await db.kioskDevice.deleteMany({ where: created });
      // Engineering, production and inventory test data (children cascade)
      await db.stockMovement.deleteMany({ where: created });
      await db.productionBatch.deleteMany({ where: created });
      await db.bom.deleteMany({ where: created });
      await db.purchaseOrder.deleteMany({ where: created });
      await db.stockItem.deleteMany({ where: created });
      await db.supplier.deleteMany({ where: created });
      await db.jobOrder.deleteMany({ where: created });
      await db.quotation.deleteMany({ where: created });
      await db.product.deleteMany({ where: { ...created, name: { startsWith: "E2E" } } });
      await db.calendarEvent.deleteMany({ where: { ...created, sourceType: { in: ["JobOrder", "ProductionBatch", "Warranty"] } } });
      // Inbox and website test data (messages cascade with their conversation)
      await db.conversation.deleteMany({ where: created });
      await db.siteInspection.deleteMany({ where: created });
      await db.calendarEvent.deleteMany({ where: { ...created, sourceType: "SiteInspection" } });
      await db.activity.deleteMany({ where: { ...created, entity: "WebsiteOrder" } });
      await db.websiteOrder.deleteMany({ where: created });
      await db.lead.deleteMany({ where: created });
      await db.webhookInbox.deleteMany({ where: created });
      await db.outbox.deleteMany({ where: created });
      await db.cannedReply.deleteMany({ where: created });
      await db.assignmentRule.deleteMany({ where: created });
      await db.setting.deleteMany({ where: { ...created, key: { startsWith: "inbox.typing." } } });
      // Accounting test data (journal lines cascade with their entry)
      await db.payment.deleteMany({ where: created });
      await db.invoice.deleteMany({ where: created });
      await db.bill.deleteMany({ where: created });
      await db.vendor.deleteMany({ where: { ...created, name: { startsWith: "E2E" } } });
      await db.expenseClaim.deleteMany({ where: created });
      await db.journalEntry.deleteMany({ where: created });
      await db.accountingPeriodLock.deleteMany({ where: created });
      await db.calendarEvent.deleteMany({ where: { ...created, sourceType: "Remittance" } });
      await db.remittance.deleteMany({ where: created });
      await db.ledgerAccount.deleteMany({ where: { ...created, name: { startsWith: "E2E" } } });
      await db.customer.deleteMany({ where: { ...created, name: { startsWith: "E2E" } } });
      // Stage 15 test data: chats made in the run (members, messages and reactions cascade),
      // messages posted to the standing channels, and chat notifications
      await db.chat.deleteMany({ where: { ...created, kind: { in: ["DM", "GROUP"] } } });
      await db.chatMessage.deleteMany({ where: created });
      await db.notification.deleteMany({ where: { ...created, kind: "chat.message" } });
      await db.setting.updateMany({ where: { key: "messaging.retentionDays", updatedAt: { gte: since } }, data: { value: 0 } });
      // Stage 13 test data
      await db.automationRun.deleteMany({ where: created });
      await db.automationRule.deleteMany({ where: { ...created, key: null } });
      await db.applicant.deleteMany({ where: created });
      await db.jobOpening.deleteMany({ where: created });
      await db.performanceReview.deleteMany({ where: created });
      await db.trainingRecord.deleteMany({ where: created });
      await db.incidentReport.deleteMany({ where: created });
      await db.assetAssignment.deleteMany({ where: created });
      await db.asset.deleteMany({ where: created });
      await db.assistantPrompt.deleteMany({ where: created });
      await db.activity.deleteMany({ where: { ...created, type: { in: ["TASK", "EMAIL"] } } });
      await db.calendarEvent.deleteMany({ where: { ...created, sourceType: { in: ["Applicant", "Automation"] } } });
      await db.quotation.deleteMany({ where: { ...created, number: { startsWith: "QTN-E2E-" } } });
      await db.notification.deleteMany({ where: { ...created, kind: { in: ["automation", "hr.review", "hr.applicant", "safety.incident", "job.assigned"] } } });
      await db.setting.deleteMany({ where: { key: { in: ["assistant.enabled", "assistant.useClaude", "reports.weekly"] }, updatedAt: { gte: since } } });
      await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "apply:" } } });
      // Employee app test data (Stage 12)
      const coes = await db.selfServiceRequest.findMany({ where: { ...created, kind: "COE", resultId: { not: null } }, select: { resultId: true } });
      const coeUploads = coes.map((c) => c.resultId!);
      await db.employeeDocument.deleteMany({ where: { uploadId: { in: coeUploads } } });
      await db.upload.deleteMany({ where: { id: { in: coeUploads } } });
      await db.selfServiceRequest.deleteMany({ where: created });
      await db.pushSubscription.deleteMany({ where: created });
      await db.notification.deleteMany({ where: { ...created, kind: { in: ["selfservice.decided", "hr.coe_request", "hr.cash_advance"] } } });
      await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: "reauth:" } } });
      await db.user.updateMany({ where: { email: { in: Object.values(E2E_ACCOUNTS).map((a) => a.email) } }, data: { locale: null } });
      // IT console test data
      await db.dataSubjectRequest.deleteMany({ where: created });
      await db.customer.deleteMany({ where: { id: { startsWith: "e2epriv" } } });
      await db.user.deleteMany({ where: { ...created, email: { startsWith: "e2e-it-" } } });
      await db.lead.deleteMany({ where: { ...created, reference: { startsWith: "INS-LIVE-" } } });
      await db.role.deleteMany({ where: { ...created, isBuiltIn: false, key: { startsWith: "E2E_" } } });
      await db.setting.deleteMany({ where: { key: { startsWith: "secret." }, updatedAt: { gte: since } } });
      await db.setting.updateMany({ where: { key: "audit.retentionYears", updatedAt: { gte: since } }, data: { value: "5" } });
      // Payroll test runs (payslips and lines cascade with the run)
      await db.loanLedgerEntry.deleteMany({ where: created });
      await db.adjustment.deleteMany({ where: created });
      await db.payrollRun.deleteMany({ where: created });
      await db.payrollPeriod.deleteMany({ where: { ...created, runs: { none: {} } } });
      await db.thirteenthMonthRun.deleteMany({ where: created });
      await db.notification.deleteMany({ where: { ...created, title: { startsWith: "Your payslip" } } });
      // The payroll test toggles the approval rule; leave it at the seeded default
      await db.setting.updateMany({ where: { key: "payroll.requireSecondApprover", updatedAt: { gte: since } }, data: { value: false } });
      // The payroll test ticks one dashboard question; put it back
      const oq = await db.setting.findUnique({ where: { key: "payroll.openQuestions.resolved" } });
      if (oq && oq.updatedAt >= since && Array.isArray(oq.value)) {
        await db.setting.update({ where: { key: oq.key }, data: { value: (oq.value as string[]).filter((x) => x !== "printer-paper") } });
      }
      const leaves = await db.leaveRequest.findMany({ where: { ...created, reason: { startsWith: "E2E" } } });
      for (const l of leaves) {
        const year = l.startDate.getUTCFullYear();
        const field = l.status === "APPROVED" ? "used" : l.status === "PENDING" || l.status === "SUPERVISOR_APPROVED" ? "pending" : null;
        if (field) await db.leaveBalance.updateMany({ where: { employeeId: l.employeeId, leaveTypeId: l.leaveTypeId, year }, data: { [field]: { decrement: l.days } } });
      }
      await db.leaveRequest.deleteMany({ where: { id: { in: leaves.map((l) => l.id) } } });
      await db.user.updateMany({ where: { email: { in: Object.values(E2E_ACCOUNTS).map((a) => a.email) } }, data: { kioskPinHash: null } });
    }
    // Data created by the click-through tests is always prefixed "E2E".
    const e2eEmployees = await db.employee.findMany({ where: { lastName: { startsWith: "E2E" } }, select: { id: true } });
    const ids = e2eEmployees.map((e) => e.id);
    await db.user.deleteMany({ where: { employeeId: { in: ids } } });
    await db.employee.deleteMany({ where: { id: { in: ids } } });
    await db.announcement.deleteMany({ where: { title: { startsWith: "E2E" } } });
    await db.calendarEvent.deleteMany({ where: { title: { startsWith: "E2E" } } });
    await db.profileChangeRequest.deleteMany({ where: { reason: { startsWith: "E2E" } } });
    await db.notification.deleteMany({ where: { OR: [{ title: { contains: "E2E" } }, { body: { contains: "E2E" } }] } });
    await db.user.updateMany({
      where: { email: { in: Object.values(E2E_ACCOUNTS).map((a) => a.email) } },
      data: { mustChangePassword: true },
    });
    await db.user.deleteMany({ where: { email: LOCKOUT_ACCOUNT.email } });
    await db.session.deleteMany({});
  } finally {
    await db.$disconnect();
  }
}

restore().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
