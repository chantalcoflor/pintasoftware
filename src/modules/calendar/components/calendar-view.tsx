"use client";

import type {
  DateSelectArg,
  EventClickArg,
  EventDropArg,
  EventInput,
  EventSourceFuncArg,
} from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin, { type EventResizeDoneArg } from "@fullcalendar/interaction";
import listPlugin from "@fullcalendar/list";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import { Plus } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import { fetchCalendarItems, moveCalendarEvent } from "../actions";
import { fromFcDate, toWall, toWallDate } from "../tz";
import { EVENT_TYPE_META, EVENT_TYPES, type CalendarItem, type EventType } from "../types";

import { EventDialog, type EventDialogState } from "./event-dialog";
import { SubscribeDialog } from "./subscribe-dialog";

export interface CalendarViewProps {
  departments: { id: string; code: string; name: string }[];
  editableDepartmentIds: string[];
  canCreateCompanyWide: boolean;
  canEdit: boolean;
  defaultDepartmentId: string | null;
  roles: { key: string; label: string }[];
  people: { id: string; name: string }[];
}

function toFcEvent(i: CalendarItem): EventInput {
  return {
    id: i.id,
    title: i.title,
    start: i.allDay ? toWallDate(i.start) : toWall(i.start),
    end: i.allDay ? toWallDate(i.end) : toWall(i.end),
    allDay: i.allDay,
    backgroundColor: i.color,
    borderColor: i.color,
    textColor: "#ffffff",
    editable: !i.readOnly && !i.isOccurrence,
    extendedProps: { item: i },
  };
}

export function CalendarView(props: CalendarViewProps) {
  const isMobile = useIsMobile();
  const ref = useRef<FullCalendar>(null);
  const [types, setTypes] = useState<Set<EventType>>(new Set());
  const [depts, setDepts] = useState<Set<string>>(new Set());
  // Read by the FullCalendar event source; updated in the handlers, not during render.
  const filters = useRef<{ types: Set<EventType>; depts: Set<string> }>({ types, depts });
  const [dialog, setDialog] = useState<EventDialogState | null>(null);

  const refetch = useCallback(() => ref.current?.getApi().refetchEvents(), []);

  const loadEvents = useCallback(async (info: EventSourceFuncArg) => {
    const items = await fetchCalendarItems(fromFcDate(info.start), fromFcDate(info.end));
    const { types: t, depts: d } = filters.current;
    return items
      .filter((i) => t.size === 0 || t.has(i.type))
      .filter(
        (i) =>
          d.size === 0 || i.departmentIds.length === 0 || i.departmentIds.some((x) => d.has(x)),
      )
      .map(toFcEvent);
  }, []);

  const applyFilters = (next: { types?: Set<EventType>; depts?: Set<string> }) => {
    filters.current = { ...filters.current, ...next };
    if (next.types) setTypes(next.types);
    if (next.depts) setDepts(next.depts);
    refetch();
  };

  const toggled = <T,>(set: Set<T>, value: T): Set<T> => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const onSelect = (arg: DateSelectArg) => {
    if (!props.canEdit) return;
    setDialog({
      mode: "create",
      start: fromFcDate(arg.start),
      end: fromFcDate(arg.end),
      allDay: arg.allDay,
    });
    arg.view.calendar.unselect();
  };

  const onClick = (arg: EventClickArg) => {
    const item = arg.event.extendedProps.item as CalendarItem;
    setDialog({ mode: item.readOnly ? "view" : "edit", item });
  };

  const onMove = async (arg: EventDropArg | EventResizeDoneArg) => {
    const item = arg.event.extendedProps.item as CalendarItem;
    if (!item.eventId || !arg.event.start) return arg.revert();
    const start = fromFcDate(arg.event.start);
    const end = arg.event.end
      ? fromFcDate(arg.event.end)
      : new Date(Date.parse(start) + (arg.event.allDay ? 86_400_000 : 3_600_000)).toISOString();
    const res = await moveCalendarEvent({ id: item.eventId, start, end, allDay: arg.event.allDay });
    if (!res.ok) {
      arg.revert();
      toast.error(res.error);
    } else {
      toast.success("Event moved");
      refetch();
    }
  };

  const typeChips = useMemo(() => EVENT_TYPES, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {props.canEdit ? (
          <Button
            onClick={() => {
              const now = new Date();
              const start = new Date(Math.ceil(now.getTime() / 3_600_000) * 3_600_000);
              setDialog({
                mode: "create",
                start: start.toISOString(),
                end: new Date(start.getTime() + 3_600_000).toISOString(),
                allDay: false,
              });
            }}
          >
            <Plus data-icon="inline-start" /> New event
          </Button>
        ) : null}
        <SubscribeDialog />
      </div>

      <div className="space-y-2" aria-label="Filters">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by event type">
          {typeChips.map((t) => {
            const on = types.has(t);
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => applyFilters({ types: toggled(types, t) })}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors pointer-coarse:min-h-11",
                  on
                    ? "border-secondary bg-secondary text-secondary-foreground"
                    : "bg-card hover:bg-muted",
                )}
              >
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={{ background: EVENT_TYPE_META[t].color }}
                />
                {EVENT_TYPE_META[t].label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by department">
          {props.departments.map((d) => {
            const on = depts.has(d.id);
            return (
              <button
                key={d.id}
                type="button"
                aria-pressed={on}
                onClick={() => applyFilters({ depts: toggled(depts, d.id) })}
                className={cn(
                  "min-h-8 rounded-full border px-3 text-xs transition-colors pointer-coarse:min-h-11",
                  on
                    ? "border-accent-foreground/30 bg-accent text-accent-foreground"
                    : "bg-card text-muted-foreground hover:bg-muted",
                )}
              >
                {d.name}
              </button>
            );
          })}
          {types.size || depts.size ? (
            <button
              type="button"
              className="min-h-8 px-2 text-xs font-medium text-orange-700 underline-offset-4 hover:underline dark:text-orange-400"
              onClick={() => applyFilters({ types: new Set(), depts: new Set() })}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </div>

      <div className="rounded-xl border bg-card p-2 sm:p-4">
        <FullCalendar
          ref={ref}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          timeZone="UTC"
          initialView={isMobile ? "agenda" : "dayGridMonth"}
          headerToolbar={
            isMobile
              ? { left: "prev,next", center: "title", right: "today" }
              : {
                  left: "prev,next today",
                  center: "title",
                  right: "dayGridMonth,timeGridWeek,timeGridDay,agenda",
                }
          }
          footerToolbar={isMobile ? { center: "agenda,dayGridMonth,timeGridDay" } : undefined}
          buttonText={{ today: "Today", month: "Month", week: "Week", day: "Day", list: "List" }}
          views={{ agenda: { type: "list", duration: { days: 30 }, buttonText: "List" } }}
          height="auto"
          firstDay={1}
          nowIndicator
          dayMaxEvents={3}
          slotMinTime="06:00:00"
          slotMaxTime="21:00:00"
          scrollTime="07:00:00"
          selectable={props.canEdit}
          selectMirror
          editable={props.canEdit}
          eventStartEditable={props.canEdit}
          eventDurationEditable={props.canEdit}
          events={loadEvents}
          select={onSelect}
          eventClick={onClick}
          eventDrop={onMove}
          eventResize={onMove}
          eventTimeFormat={{ hour: "numeric", minute: "2-digit", meridiem: "short" }}
        />
      </div>

      {dialog ? (
        <EventDialog
          state={dialog}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            refetch();
          }}
          departments={props.departments}
          editableDepartmentIds={props.editableDepartmentIds}
          canCreateCompanyWide={props.canCreateCompanyWide}
          defaultDepartmentId={props.defaultDepartmentId}
          roles={props.roles}
          people={props.people}
        />
      ) : null}
    </div>
  );
}
