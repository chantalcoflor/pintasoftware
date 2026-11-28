/** Shared calendar types and colors (safe for client and server). */

export const EVENT_TYPES = [
  "HOLIDAY",
  "PAYDAY",
  "LEAVE",
  "JOB",
  "INSPECTION",
  "PRODUCTION",
  "MEETING",
  "TRAINING",
  "DEADLINE",
  "OTHER",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Types a person can create by hand (the rest come from other modules). */
export const MANUAL_EVENT_TYPES = [
  "MEETING",
  "TRAINING",
  "DEADLINE",
  "OTHER",
] as const satisfies readonly EventType[];

export const EVENT_TYPE_META: Record<EventType, { label: string; color: string }> = {
  HOLIDAY: { label: "Holiday", color: "#d32f2f" },
  PAYDAY: { label: "Payday", color: "#1f7a4d" },
  LEAVE: { label: "Leave", color: "#7b3fbf" },
  JOB: { label: "Job", color: "#fd6600" },
  INSPECTION: { label: "Inspection", color: "#0b5d5c" },
  PRODUCTION: { label: "Production", color: "#1d63c4" },
  MEETING: { label: "Meeting", color: "#6b7785" },
  TRAINING: { label: "Training", color: "#4f46e5" },
  DEADLINE: { label: "Deadline", color: "#c98a00" },
  OTHER: { label: "Other", color: "#64748b" },
};

export type EventVisibility = "ALL" | "ROLES" | "DEPARTMENTS" | "PRIVATE";

export interface CalendarItem {
  /** Unique per occurrence ("evt_x::2026-06-15T23:00:00.000Z" for recurring occurrences) */
  id: string;
  /** CalendarEvent id for manual events; null for auto events */
  eventId: string | null;
  title: string;
  /** ISO UTC instants. All-day items run from Manila midnight to the next Manila midnight. */
  start: string;
  end: string;
  allDay: boolean;
  type: EventType;
  color: string;
  readOnly: boolean;
  sourceHref: string | null;
  location: string | null;
  description: string | null;
  departmentIds: string[];
  visibility: EventVisibility;
  roleKeys: string[];
  attendeeIds: string[];
  rrule: string | null;
  reminders: number[];
  createdById: string | null;
  /** True when this item is one occurrence of a recurring series */
  isOccurrence: boolean;
}
