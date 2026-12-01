import "server-only";

import type { PermissionKey } from "@/config/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { addDays, formatManila, manilaEndOfDay, manilaStartOfDay, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { available } from "@/modules/leave/rules";

/** One kind of question Pinta can answer from its own data. */
export interface Intent {
  key: string;
  /** Example shown in the panel */
  example: string;
  match: RegExp;
  /** Any one of these lets the user ask it */
  permissions: PermissionKey[];
  /** HR, payroll or personal data: answered by Pinta only, never sent to an outside model */
  localOnly: boolean;
  answer: (user: SessionUser) => Promise<string>;
}

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const INTENTS: Intent[] = [
  {
    key: "pending-leave",
    example: "How many leaves are pending?",
    match: /\b(pending|waiting|for approval)\b.*\bleaves?\b|\bleaves?\b.*\b(pending|approval|approve)\b/i,
    permissions: ["leave.approve", "leave.approveCrew"],
    localOnly: true,
    async answer() {
      const rows = await db.leaveRequest.findMany({ where: { status: { in: ["PENDING", "SUPERVISOR_APPROVED"] } }, include: { employee: { select: { firstName: true, lastName: true } }, leaveType: { select: { name: true } } }, orderBy: { startDate: "asc" }, take: 10 });
      if (!rows.length) return "No leave requests are waiting for approval.";
      return `${plural(rows.length, "leave request")} waiting:\n${rows.map((l) => `• ${l.employee.firstName} ${l.employee.lastName}: ${l.leaveType.name}, ${formatManila(l.startDate)} (${Number(l.days)} day${Number(l.days) === 1 ? "" : "s"})`).join("\n")}\nOpen Leave to decide.`;
    },
  },
  {
    key: "on-leave-today",
    example: "Who is on leave today?",
    match: /\b(who|anyone)\b.*\b(on leave|absent|off)\b.*\b(today|now)\b|\bon leave today\b/i,
    permissions: ["hr.view", "leave.approve", "attendance.viewCrew"],
    localOnly: true,
    async answer() {
      const t = day(toManilaYmd());
      const rows = await db.leaveRequest.findMany({ where: { status: "APPROVED", startDate: { lte: t }, endDate: { gte: t } }, include: { employee: { select: { firstName: true, lastName: true } }, leaveType: { select: { name: true } } } });
      return rows.length ? `On leave today:\n${rows.map((l) => `• ${l.employee.firstName} ${l.employee.lastName} (${l.leaveType.name})`).join("\n")}` : "No one is on approved leave today.";
    },
  },
  {
    key: "my-leave",
    example: "How many leave days do I have left?",
    match: /\b(my|i have)\b.*\b(leave|vacation|sick)\b.*\b(left|balance|remaining)\b|\bleave balance\b/i,
    permissions: ["me.leave"],
    localOnly: true,
    async answer(user) {
      if (!user.employeeId) return "Your login isn't linked to an employee record.";
      const year = Number(toManilaYmd().slice(0, 4));
      const b = await db.leaveBalance.findMany({ where: { employeeId: user.employeeId, year }, include: { leaveType: { select: { name: true } } } });
      if (!b.length) return "No leave balances are set up for you this year; ask HR.";
      return `Your ${year} leave:\n${b.map((x) => `• ${x.leaveType.name}: ${available({ entitled: Number(x.entitled), carriedOver: Number(x.carriedOver), adjusted: Number(x.adjusted), used: Number(x.used), pending: Number(x.pending), converted: Number(x.converted) })} available (${Number(x.used)} used, ${Number(x.pending)} pending)`).join("\n")}`;
    },
  },
  {
    key: "new-leads",
    example: "How many new leads came in this week?",
    match: /\bleads?\b/i,
    permissions: ["crm.view"],
    localOnly: false,
    async answer() {
      const today = toManilaYmd();
      const since = manilaStartOfDay(addDays(today, -6));
      const [week, open, unassigned] = await Promise.all([
        db.lead.groupBy({ by: ["source"], where: { createdAt: { gte: since }, deletedAt: null }, _count: true }),
        db.lead.count({ where: { status: { in: ["NEW", "CONTACTED", "QUALIFIED", "QUOTED"] }, deletedAt: null } }),
        db.lead.count({ where: { status: "NEW", assignedToId: null, deletedAt: null } }),
      ]);
      const total = week.reduce((a, w) => a + w._count, 0);
      return `${plural(total, "new lead")} in the last 7 days${total ? ` (${week.map((w) => `${w.source.toLowerCase()} ${w._count}`).join(", ")})` : ""}. ${plural(open, "lead")} still open, ${unassigned} new and unassigned.`;
    },
  },
  {
    key: "unanswered",
    example: "Which conversations are waiting for a reply?",
    match: /\b(unanswered|waiting|overdue|no reply|unreplied)\b.*\b(conversations?|messages?|inquir(y|ies)|chats?)\b|\binbox\b/i,
    permissions: ["inbox.view"],
    localOnly: false,
    async answer() {
      const now = new Date();
      const rows = await db.conversation.findMany({ where: { status: { in: ["OPEN", "PENDING"] }, firstRespondedAt: null }, orderBy: { createdAt: "asc" }, take: 8, select: { subject: true, channel: true, firstResponseDueAt: true, customer: { select: { name: true } } } });
      if (!rows.length) return "Every open conversation has a first reply.";
      const late = rows.filter((r) => r.firstResponseDueAt && r.firstResponseDueAt < now).length;
      return `${plural(rows.length, "conversation")} without a first reply${late ? `, ${late} past the SLA` : ""}:\n${rows.map((r) => `• ${r.customer?.name ?? "Unknown"} (${r.channel.toLowerCase()})${r.subject ? `: ${r.subject}` : ""}`).join("\n")}`;
    },
  },
  {
    key: "quotations",
    example: "Which quotations are waiting for the customer?",
    match: /\bquot(e|ation)s?\b/i,
    permissions: ["crm.view"],
    localOnly: false,
    async answer() {
      const rows = await db.quotation.findMany({ where: { status: "SENT" }, orderBy: { sentAt: "asc" }, take: 10, select: { number: true, totalCentavos: true, sentAt: true, customer: { select: { name: true } } } });
      if (!rows.length) return "No sent quotations are waiting for an answer.";
      return `${plural(rows.length, "quotation")} sent and waiting:\n${rows.map((q) => `• ${q.number} · ${q.customer.name} · ${formatPHP(q.totalCentavos)}${q.sentAt ? ` · sent ${formatManila(q.sentAt)}` : ""}`).join("\n")}`;
    },
  },
  {
    key: "low-stock",
    example: "What's low on stock?",
    match: /\b(low|reorder|running out|out of)\b.*\b(stock|inventory|materials?)\b|\bstock\b/i,
    permissions: ["inventory.view"],
    localOnly: false,
    async answer() {
      const low = await db.$queryRaw<Array<{ sku: string; name: string; unit: string; qtyOnHand: unknown; reorderPoint: unknown }>>`SELECT sku, name, unit, "qtyOnHand", "reorderPoint" FROM "StockItem" WHERE "isActive" AND "reorderPoint" > 0 AND "qtyOnHand" <= "reorderPoint" ORDER BY name LIMIT 15`;
      return low.length ? `${plural(low.length, "item")} at or below the reorder point:\n${low.map((i) => `• ${i.name} (${i.sku}): ${Number(i.qtyOnHand)} ${i.unit}, reorder at ${Number(i.reorderPoint)}`).join("\n")}` : "Nothing is below its reorder point.";
    },
  },
  {
    key: "jobs",
    example: "Which jobs are ongoing?",
    match: /\bjobs?\b|\bjob orders?\b|\bcrews?\b/i,
    permissions: ["ops.view"],
    localOnly: false,
    async answer() {
      const rows = await db.jobOrder.findMany({ where: { status: { in: ["ONGOING", "PLANNED"] } }, orderBy: [{ status: "asc" }, { startDate: "asc" }], take: 12, select: { number: true, title: true, status: true, progressPct: true, startDate: true, customer: { select: { name: true } } } });
      if (!rows.length) return "No planned or ongoing job orders.";
      return rows.map((j) => `• ${j.number} ${j.title} (${j.customer.name}): ${j.status.toLowerCase()}${j.status === "ONGOING" ? `, ${j.progressPct}%` : j.startDate ? `, starts ${formatManila(j.startDate)}` : ""}`).join("\n");
    },
  },
  {
    key: "inspections",
    example: "What inspections are scheduled this week?",
    match: /\binspections?\b/i,
    permissions: ["ops.view"],
    localOnly: false,
    async answer() {
      const today = toManilaYmd();
      const rows = await db.siteInspection.findMany({ where: { status: { in: ["TENTATIVE", "SCHEDULED"] }, scheduledAt: { gte: manilaStartOfDay(today), lte: manilaEndOfDay(addDays(today, 7)) } }, orderBy: { scheduledAt: "asc" }, select: { number: true, address: true, scheduledAt: true, status: true, customer: { select: { name: true } } } });
      return rows.length ? `Next 7 days:\n${rows.map((i) => `• ${formatManila(i.scheduledAt!, "EEE MMM d, h:mm a")} · ${i.customer.name} · ${i.address}${i.status === "TENTATIVE" ? " (tentative)" : ""}`).join("\n")}` : "No inspections in the next 7 days.";
    },
  },
  {
    key: "payroll",
    example: "What's the status of this payroll?",
    match: /\bpayroll\b|\bpayday\b|\bcut-?off\b/i,
    permissions: ["payroll.view"],
    localOnly: true,
    async answer() {
      const runs = await db.payrollRun.findMany({ where: { isCurrent: true }, orderBy: { period: { payDate: "desc" } }, take: 3, include: { period: true } });
      if (!runs.length) return "No payroll runs yet.";
      return runs.map((r) => `• ${r.period.code} (pay ${formatManila(r.period.payDate)}): ${r.status.toLowerCase()}`).join("\n");
    },
  },
  {
    key: "expenses",
    example: "Any expense claims to approve?",
    match: /\bexpenses?\b|\breimburse/i,
    permissions: ["accounting.view"],
    localOnly: true,
    async answer() {
      const n = await db.expenseClaim.count({ where: { status: "PENDING" } });
      return n ? `${plural(n, "expense claim")} waiting for approval in Accounting.` : "No expense claims are waiting.";
    },
  },
];

export const intentsFor = (user: Pick<SessionUser, "permissions">) => INTENTS.filter((i) => i.permissions.some((p) => user.permissions.has(p)));
export const matchIntent = (user: Pick<SessionUser, "permissions">, q: string) => intentsFor(user).find((i) => i.match.test(q)) ?? null;
