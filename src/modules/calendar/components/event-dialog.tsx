"use client";

import { ExternalLink, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "../actions";
import { rruleToRecurrence, type Recurrence } from "../recurrence";
import type { EventInput } from "../schemas";
import { toWall, toWallDate, wallToIso } from "../tz";
import { EVENT_TYPE_META, MANUAL_EVENT_TYPES, type CalendarItem } from "../types";

export type EventDialogState =
  | { mode: "create"; start: string; end: string; allDay: boolean }
  | { mode: "edit" | "view"; item: CalendarItem };

interface Props {
  state: EventDialogState;
  onClose: () => void;
  onSaved: () => void;
  departments: { id: string; code: string; name: string }[];
  editableDepartmentIds: string[];
  canCreateCompanyWide: boolean;
  defaultDepartmentId: string | null;
  roles: { key: string; label: string }[];
  people: { id: string; name: string }[];
}

const selectCls =
  "border-input bg-transparent dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-3 pointer-coarse:h-11";

function fmtRange(item: CalendarItem): string {
  const s = new Date(`${toWall(item.start)}Z`);
  const e = new Date(`${toWall(item.end)}Z`);
  const date = (d: Date) =>
    d.toLocaleDateString("en-PH", {
      timeZone: "UTC",
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  const time = (d: Date) =>
    d.toLocaleTimeString("en-PH", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
  if (item.allDay) {
    const last = new Date(e.getTime() - 86_400_000);
    return last.getTime() <= s.getTime() ? date(s) : `${date(s)} – ${date(last)}`;
  }
  return s.toDateString() === e.toDateString()
    ? `${date(s)} · ${time(s)} – ${time(e)}`
    : `${date(s)} ${time(s)} – ${date(e)} ${time(e)}`;
}

export function EventDialog(props: Props) {
  const { state } = props;
  if (state.mode === "view") return <ViewDialog item={state.item} onClose={props.onClose} />;
  return <EditDialog {...props} />;
}

function ViewDialog({ item, onClose }: { item: CalendarItem; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 text-xs font-medium">
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ background: item.color }}
            />
            {EVENT_TYPE_META[item.type].label}
          </div>
          <DialogTitle>{item.title}</DialogTitle>
          <DialogDescription>{fmtRange(item)}</DialogDescription>
        </DialogHeader>
        {item.location ? <p className="text-sm">📍 {item.location}</p> : null}
        {item.description ? (
          <p className="text-sm whitespace-pre-wrap text-muted-foreground">{item.description}</p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {item.eventId
            ? "You can view this event but not change it."
            : "Added automatically from its source; edit it there."}
        </p>
        <DialogFooter>
          {item.sourceHref ? (
            <Button variant="outline" render={<Link href={item.sourceHref} />}>
              Open source <ExternalLink data-icon="inline-end" />
            </Button>
          ) : null}
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog(props: Props) {
  const { state } = props;
  const item = state.mode === "edit" ? state.item : null;
  const initialAllDay = item ? item.allDay : state.mode === "create" ? state.allDay : false;
  const startIso = item
    ? item.start
    : state.mode === "create"
      ? state.start
      : new Date().toISOString();
  const endIso = item ? item.end : state.mode === "create" ? state.end : new Date().toISOString();
  const recurring = Boolean(item?.rrule);

  const [title, setTitle] = useState(item?.title ?? "");
  const [type, setType] = useState<(typeof MANUAL_EVENT_TYPES)[number]>(
    item && (MANUAL_EVENT_TYPES as readonly string[]).includes(item.type)
      ? (item.type as (typeof MANUAL_EVENT_TYPES)[number])
      : "MEETING",
  );
  const [allDay, setAllDay] = useState(initialAllDay);
  // All-day end is exclusive in storage; the form shows the inclusive last day.
  const [startDate, setStartDate] = useState(toWallDate(startIso));
  const [endDate, setEndDate] = useState(
    toWallDate(new Date(Date.parse(endIso) - (initialAllDay ? 86_400_000 : 0))),
  );
  const [startTime, setStartTime] = useState(toWall(startIso).slice(11, 16));
  const [endTime, setEndTime] = useState(toWall(endIso).slice(11, 16));
  const [location, setLocation] = useState(item?.location ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [departmentIds, setDepartmentIds] = useState<string[]>(
    item?.departmentIds ??
      (props.canCreateCompanyWide
        ? []
        : props.defaultDepartmentId &&
            props.editableDepartmentIds.includes(props.defaultDepartmentId)
          ? [props.defaultDepartmentId]
          : props.editableDepartmentIds.slice(0, 1)),
  );
  const [visibility, setVisibility] = useState<EventInput["visibility"]>(item?.visibility ?? "ALL");
  const [roleKeys, setRoleKeys] = useState<string[]>(item?.roleKeys ?? []);
  const [attendeeIds, setAttendeeIds] = useState<string[]>(item?.attendeeIds ?? []);
  const [reminders, setReminders] = useState<number[]>(item?.reminders ?? []);
  const [recurrence, setRecurrence] = useState<Recurrence>(rruleToRecurrence(item?.rrule));
  const [until, setUntil] = useState("");
  const [peopleQuery, setPeopleQuery] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const toggleIn = (list: string[], v: string, set: (l: string[]) => void) =>
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const editableDepts = props.departments.filter(
    (d) =>
      props.canCreateCompanyWide ||
      props.editableDepartmentIds.includes(d.id) ||
      departmentIds.includes(d.id),
  );

  const build = (): EventInput => {
    const s = allDay ? wallToIso(startDate) : wallToIso(`${startDate}T${startTime}`);
    const e = allDay
      ? new Date(Date.parse(wallToIso(endDate)) + 86_400_000).toISOString()
      : wallToIso(`${endDate}T${endTime}`);
    return {
      title,
      type,
      allDay,
      start: s,
      end: e,
      location: location || null,
      description: description || null,
      departmentIds,
      visibility,
      roleKeys,
      attendeeIds,
      reminders: reminders.filter((r): r is 1440 | 60 => r === 1440 || r === 60),
      recurrence,
      recurrenceUntil: until || null,
    };
  };

  const save = () =>
    start(async () => {
      setError(null);
      const input = build();
      const res = item?.eventId
        ? await updateCalendarEvent(item.eventId, input)
        : await createCalendarEvent(input);
      if (!res.ok) return setError(res.error);
      toast.success(item ? "Event updated" : "Event added");
      props.onSaved();
    });

  const remove = () =>
    start(async () => {
      if (!item?.eventId) return;
      if (
        !window.confirm(
          recurring ? "Delete every occurrence of this recurring event?" : "Delete this event?",
        )
      )
        return;
      const res = await deleteCalendarEvent(item.eventId);
      if (!res.ok) return setError(res.error);
      toast.success("Event deleted");
      props.onSaved();
    });

  const people = props.people.filter(
    (p) => !peopleQuery || p.name.toLowerCase().includes(peopleQuery.toLowerCase()),
  );

  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{item ? "Edit event" : "New event"}</DialogTitle>
          {recurring ? (
            <DialogDescription>Changes apply to every occurrence.</DialogDescription>
          ) : null}
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(ev) => {
            ev.preventDefault();
            save();
          }}
        >
          {error ? (
            <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="ev-title">Title</Label>
            <Input
              id="ev-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
              autoFocus
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ev-type">Type</Label>
              <select
                id="ev-type"
                className={selectCls}
                value={type}
                onChange={(e) => setType(e.target.value as typeof type)}
              >
                {MANUAL_EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {EVENT_TYPE_META[t].label}
                  </option>
                ))}
              </select>
            </div>
            <label className="mt-6 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
              />
              All day
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ev-start">Starts</Label>
              <Input
                id="ev-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
              {!allDay ? (
                <Input
                  aria-label="Start time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  required
                />
              ) : null}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ev-end">Ends</Label>
              <Input
                id="ev-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
              {!allDay ? (
                <Input
                  aria-label="End time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  required
                />
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ev-repeat">Repeats</Label>
              <select
                id="ev-repeat"
                className={selectCls}
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as Recurrence)}
              >
                <option value="NONE">Doesn&apos;t repeat</option>
                <option value="DAILY">Every day</option>
                <option value="WEEKLY">Every week</option>
                <option value="MONTHLY">Every month</option>
              </select>
            </div>
            {recurrence !== "NONE" ? (
              <div className="grid gap-1.5">
                <Label htmlFor="ev-until">Until (optional)</Label>
                <Input
                  id="ev-until"
                  type="date"
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                />
              </div>
            ) : null}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ev-location">Location</Label>
            <Input
              id="ev-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Plant conference room"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ev-notes">Notes</Label>
            <Textarea
              id="ev-notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Department</legend>
            <p className="-mt-1 text-xs text-muted-foreground">
              {props.canCreateCompanyWide
                ? "Leave all unticked for a company-wide event."
                : "Pick the department this event belongs to."}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {editableDepts.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={departmentIds.includes(d.id)}
                    onChange={() => toggleIn(departmentIds, d.id, setDepartmentIds)}
                  />
                  {d.name}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-1.5">
            <Label htmlFor="ev-vis">Who can see it</Label>
            <select
              id="ev-vis"
              className={selectCls}
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as typeof visibility)}
            >
              <option value="ALL">Everyone</option>
              <option value="DEPARTMENTS">Only the chosen departments</option>
              <option value="ROLES">Only some roles</option>
              <option value="PRIVATE">Only me and the attendees</option>
            </select>
          </div>
          {visibility === "ROLES" ? (
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {props.roles.map((r) => (
                <label key={r.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={roleKeys.includes(r.key)}
                    onChange={() => toggleIn(roleKeys, r.key, setRoleKeys)}
                  />
                  {r.label}
                </label>
              ))}
            </div>
          ) : null}

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Attendees (optional)</legend>
            <Input
              aria-label="Search people"
              placeholder="Search people"
              value={peopleQuery}
              onChange={(e) => setPeopleQuery(e.target.value)}
            />
            <div className="max-h-32 overflow-y-auto rounded-lg border p-2">
              {people.length ? (
                people.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 py-1 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={attendeeIds.includes(p.id)}
                      onChange={() => toggleIn(attendeeIds, p.id, setAttendeeIds)}
                    />
                    {p.name}
                  </label>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">No one matches.</p>
              )}
            </div>
          </fieldset>

          <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
            <legend className="mb-1 w-full text-sm font-medium">Remind me</legend>
            {[
              [1440, "1 day before"],
              [60, "1 hour before"],
            ].map(([m, label]) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={reminders.includes(m as number)}
                  onChange={() =>
                    setReminders(
                      reminders.includes(m as number)
                        ? reminders.filter((x) => x !== m)
                        : [...reminders, m as number],
                    )
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>

          <DialogFooter className="gap-2">
            {item?.eventId ? (
              <Button
                type="button"
                variant="destructive"
                onClick={remove}
                disabled={pending}
                className="sm:mr-auto"
              >
                <Trash2 data-icon="inline-start" /> Delete
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={props.onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
