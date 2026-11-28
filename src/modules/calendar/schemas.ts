import { z } from "zod";

import { MANUAL_EVENT_TYPES } from "./types";

const iso = z.iso.datetime({ offset: true });

export const eventInputSchema = z
  .object({
    title: z.string().trim().min(1, "Add a title.").max(200),
    type: z.enum(MANUAL_EVENT_TYPES),
    allDay: z.boolean(),
    /** ISO instants (UTC). For all-day events: Manila midnight of first day / day after last day. */
    start: iso,
    end: iso,
    location: z.string().trim().max(200).optional().nullable(),
    description: z.string().trim().max(4000).optional().nullable(),
    /** Departments the event belongs to (empty = company-wide) */
    departmentIds: z.array(z.string()).max(30).default([]),
    visibility: z.enum(["ALL", "ROLES", "DEPARTMENTS", "PRIVATE"]),
    roleKeys: z.array(z.string()).max(20).default([]),
    attendeeIds: z.array(z.string()).max(200).default([]),
    reminders: z
      .array(z.union([z.literal(1440), z.literal(60)]))
      .max(2)
      .default([]),
    recurrence: z.enum(["NONE", "DAILY", "WEEKLY", "MONTHLY"]).default("NONE"),
    recurrenceUntil: z.iso.date().optional().nullable(),
  })
  .refine((v) => new Date(v.end) > new Date(v.start), {
    message: "End must be after start.",
    path: ["end"],
  })
  .refine((v) => v.visibility !== "ROLES" || v.roleKeys.length > 0, {
    message: "Pick at least one role.",
    path: ["roleKeys"],
  })
  .refine((v) => v.visibility !== "DEPARTMENTS" || v.departmentIds.length > 0, {
    message: "Pick at least one department.",
    path: ["departmentIds"],
  });

export type EventInput = z.input<typeof eventInputSchema>;

export const moveSchema = z.object({
  id: z.string().min(1),
  start: iso,
  end: iso,
  allDay: z.boolean(),
});
