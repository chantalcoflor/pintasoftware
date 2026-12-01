/**
 * What automations can listen to and do (Stage 13). Pure data and functions: the rule builder
 * reads this catalog, and the engine evaluates conditions and fills message templates with it.
 */

export type FieldType = "text" | "number" | "boolean";
export interface EventField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
}
export interface EventDef {
  key: string;
  label: string;
  subject: "Lead" | "Quotation" | "SiteInspection" | "JobOrder" | "Warranty" | "EmployeeDocument" | "Employee" | "LeaveRequest" | "StockItem" | "PayrollRun";
  /** "instant" fires when it happens; "daily" is found by the morning scan */
  timing: "instant" | "daily";
  fields: EventField[];
  /** Who "the customer" is for customer messages */
  hasCustomer: boolean;
}

const customerFields: EventField[] = [
  { key: "customer.name", label: "Customer name", type: "text" },
  { key: "customer.hasEmail", label: "Customer has e-mail", type: "boolean" },
  { key: "customer.hasWhatsApp", label: "Customer has WhatsApp", type: "boolean" },
];

export const EVENTS: EventDef[] = [
  {
    key: "lead.created",
    label: "Lead created",
    subject: "Lead",
    timing: "instant",
    hasCustomer: true,
    fields: [
      { key: "source", label: "Source", type: "text", options: ["WEBSITE", "WHATSAPP", "MESSENGER", "VIBER", "EMAIL", "PHONE", "WALK_IN", "AGENT"] },
      { key: "type", label: "Lead type", type: "text", options: ["SITE_INSPECTION", "QUOTATION", "DEALER_APPLICATION", "CONTACT", "GENERAL"] },
      { key: "provinceCode", label: "Province code", type: "text" },
      { key: "value", label: "Value (₱)", type: "number" },
      { key: "assigned", label: "Has an owner", type: "boolean" },
      ...customerFields,
    ],
  },
  {
    key: "quotation.sent",
    label: "Quotation sent",
    subject: "Quotation",
    timing: "instant",
    hasCustomer: true,
    fields: [
      { key: "status", label: "Status (when the rule runs)", type: "text", options: ["SENT", "ACCEPTED", "REJECTED", "EXPIRED"] },
      { key: "total", label: "Total (₱)", type: "number" },
      { key: "customerReplied", label: "Customer replied since it was sent", type: "boolean" },
      ...customerFields,
    ],
  },
  {
    key: "inspection.tomorrow",
    label: "Site inspection is tomorrow",
    subject: "SiteInspection",
    timing: "daily",
    hasCustomer: true,
    fields: [{ key: "status", label: "Status", type: "text", options: ["TENTATIVE", "SCHEDULED", "DONE", "CANCELLED"] }, ...customerFields],
  },
  {
    key: "leave.approved",
    label: "Leave approved",
    subject: "LeaveRequest",
    timing: "instant",
    hasCustomer: false,
    fields: [
      { key: "days", label: "Days", type: "number" },
      { key: "leaveType", label: "Leave type", type: "text" },
      { key: "department", label: "Department", type: "text" },
    ],
  },
  {
    key: "probation.day150",
    label: "Probation day 150",
    subject: "Employee",
    timing: "daily",
    hasCustomer: false,
    fields: [{ key: "department", label: "Department", type: "text" }],
  },
  {
    key: "document.expiring",
    label: "201 document expiring",
    subject: "EmployeeDocument",
    timing: "daily",
    hasCustomer: false,
    fields: [
      { key: "daysLeft", label: "Days until it expires", type: "number" },
      { key: "documentType", label: "Document type", type: "text" },
    ],
  },
  {
    key: "stock.low",
    label: "Stock below reorder point",
    subject: "StockItem",
    timing: "daily",
    hasCustomer: false,
    fields: [
      { key: "itemType", label: "Item type", type: "text", options: ["RAW", "FINISHED", "PACKAGING", "TOOL"] },
      { key: "onHand", label: "On hand", type: "number" },
    ],
  },
  {
    key: "payroll.approved",
    label: "Payroll approved",
    subject: "PayrollRun",
    timing: "instant",
    hasCustomer: false,
    fields: [{ key: "employees", label: "Payslips", type: "number" }],
  },
  {
    key: "job.completed",
    label: "Job order completed",
    subject: "JobOrder",
    timing: "instant",
    hasCustomer: true,
    fields: [{ key: "contract", label: "Contract (₱)", type: "number" }, { key: "status", label: "Status (when the rule runs)", type: "text", options: ["DONE", "ONGOING", "ON_HOLD", "CANCELLED"] }, ...customerFields],
  },
  {
    key: "warranty.expiring",
    label: "Warranty expiring",
    subject: "Warranty",
    timing: "daily",
    hasCustomer: true,
    fields: [{ key: "daysLeft", label: "Days until it ends", type: "number" }, ...customerFields],
  },
];

export const eventDef = (key: string) => EVENTS.find((e) => e.key === key) ?? null;

export const OPS = ["eq", "neq", "gt", "lt", "contains", "is"] as const;
export type Op = (typeof OPS)[number];
export const OP_LABEL: Record<Op, string> = { eq: "is", neq: "is not", gt: "is more than", lt: "is less than", contains: "contains", is: "is yes/no" };
export interface Condition {
  field: string;
  op: Op;
  value: string;
}

export const ACTION_TYPES = ["notify", "task", "email", "message_customer", "whatsapp_template", "assign", "event"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];
export const ACTION_LABEL: Record<ActionType, string> = {
  notify: "Notify people in Pinta",
  task: "Create a task",
  email: "Send an e-mail",
  message_customer: "Message the customer",
  whatsapp_template: "Send a WhatsApp template",
  assign: "Assign the lead",
  event: "Add a calendar event",
};
/**
 * to: "role:ADMIN" | "user:<id>" | "owner" (lead/quotation owner, inspection engineer) | "employee" (the employee concerned) | "customer"
 */
export interface Action {
  type: ActionType;
  to?: string;
  title?: string;
  body?: string;
  template?: string;
  language?: string;
  dueInDays?: number;
  userId?: string;
}

/** Read "customer.name" style paths. */
export function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

export function matches(c: Condition, payload: unknown): boolean {
  const v = getPath(payload, c.field);
  switch (c.op) {
    case "is":
      return Boolean(v) === (c.value === "true" || c.value === "yes");
    case "eq":
      return String(v ?? "").toLowerCase() === c.value.trim().toLowerCase();
    case "neq":
      return String(v ?? "").toLowerCase() !== c.value.trim().toLowerCase();
    case "gt":
      return Number(v) > Number(c.value);
    case "lt":
      return Number(v) < Number(c.value);
    case "contains":
      return String(v ?? "").toLowerCase().includes(c.value.trim().toLowerCase());
  }
}

export const allMatch = (conditions: readonly Condition[], payload: unknown) => conditions.every((c) => matches(c, payload));

/** "Hi {{customer.name}}" → "Hi Ana". Unknown fields become empty. */
export function fill(template: string, payload: unknown): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k: string) => {
    const v = getPath(payload, k);
    return v === undefined || v === null ? "" : String(v);
  });
}

/** Delay picker ↔ minutes. */
export const delayLabel = (m: number) => (m === 0 ? "right away" : m % 1440 === 0 ? `after ${m / 1440} day${m === 1440 ? "" : "s"}` : `after ${Math.round(m / 60)} hour(s)`);
