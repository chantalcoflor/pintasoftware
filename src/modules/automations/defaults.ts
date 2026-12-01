import type { Action, Condition } from "./catalog";

export interface DefaultRule {
  key: string;
  name: string;
  event: string;
  delayMinutes: number;
  conditions: Condition[];
  actions: Action[];
}

const DAY = 1440;

/** The five rules the brief asks for. Seeded once by key; edits made in Pinta are kept. */
export const DEFAULT_RULES: DefaultRule[] = [
  {
    key: "quotation-follow-up",
    name: "Follow up a quotation 3 days after sending if the customer hasn't replied",
    event: "quotation.sent",
    delayMinutes: 3 * DAY,
    conditions: [
      { field: "status", op: "eq", value: "SENT" },
      { field: "customerReplied", op: "is", value: "false" },
    ],
    actions: [
      { type: "task", to: "owner", title: "Follow up quotation {{number}} with {{customer.name}}", body: "Sent {{sentOn}} for ₱{{total}} and no reply yet. Call or message the customer.", dueInDays: 0 },
      { type: "notify", to: "owner", title: "No reply yet on quotation {{number}}", body: "{{customer.name}} hasn't replied since {{sentOn}}." },
    ],
  },
  {
    key: "inspection-reminder",
    name: "Remind the customer the day before a site inspection",
    event: "inspection.tomorrow",
    delayMinutes: 0,
    conditions: [],
    actions: [
      {
        type: "message_customer",
        to: "customer",
        body: "Hi {{customer.name}}, this is COVERALL (CPPMI). A reminder that our engineer will inspect {{address}} on {{when}}. Reply to this message if you need to change the schedule. Thank you!",
      },
    ],
  },
  {
    key: "post-job-satisfaction",
    name: "Ask the customer how we did 7 days after a job is done",
    event: "job.completed",
    delayMinutes: 7 * DAY,
    conditions: [{ field: "status", op: "eq", value: "DONE" }],
    actions: [
      {
        type: "message_customer",
        to: "customer",
        body: "Hi {{customer.name}}, thank you for choosing COVERALL for {{title}}. How satisfied are you with the work, from 1 (poor) to 5 (excellent)? Your reply helps our crews improve.",
      },
    ],
  },
  {
    key: "warranty-recoat-offer",
    name: "Offer a re-coating 60 days before a warranty ends",
    event: "warranty.expiring",
    delayMinutes: 0,
    conditions: [{ field: "daysLeft", op: "lt", value: "61" }],
    actions: [
      {
        type: "message_customer",
        to: "customer",
        body: "Hi {{customer.name}}, the warranty on {{title}} ({{number}}) ends on {{endsOn}}. A fresh coat now keeps your surface protected. Reply to schedule a free inspection and quotation.",
      },
      { type: "task", to: "role:ENGINEERING", title: "Re-coating offer: {{number}} warranty ends {{endsOn}}", body: "Follow up with {{customer.name}}.", dueInDays: 7 },
    ],
  },
  {
    key: "document-expiry",
    name: "Alert HR 30 days before a 201 document expires",
    event: "document.expiring",
    delayMinutes: 0,
    conditions: [{ field: "daysLeft", op: "lt", value: "31" }],
    actions: [
      { type: "notify", to: "role:ADMIN", title: "{{employee}}: {{document}} expires {{expiresOn}}", body: "Ask for a renewed copy for the 201 file." },
      { type: "notify", to: "employee", title: "Your {{document}} expires {{expiresOn}}", body: "Please give HR a renewed copy." },
    ],
  },
];
