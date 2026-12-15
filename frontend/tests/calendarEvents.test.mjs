import { strict as assert } from "node:assert";
import { test } from "node:test";
import React from "react";
import { renderToString } from "react-dom/server";
import FullCalendar from "@fullcalendar/react";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import { toCalendarEvent } from "../src/calendarEvents.mjs";

test("FullCalendar renders each event type with its legend color in month and week views", () => {
  const events = [
    { event_id: "work", event_type: "WORK", fund_id: 1, fund_code: "Work", hours: 2 },
    { event_id: "group", event_type: "WORK", allocation_group_name: "Group", hours: 2 },
    { event_id: "full", event_type: "LEAVE", leave_type: "FULL_DAY", leave_label: "Full-day leave" },
    { event_id: "half", event_type: "LEAVE", leave_type: "HALF_DAY", leave_label: "Half-day leave" },
  ].map((event) => toCalendarEvent({ ...event, date: "2026-03-04" }, "USER"));

  for (const initialView of ["dayGridMonth", "timeGridWeek"]) {
    const html = renderToString(React.createElement(FullCalendar, {
      plugins: [classicThemePlugin, dayGridPlugin, timeGridPlugin],
      initialView,
      initialDate: "2026-03-04",
      events,
      dayMaxEvents: false,
    }));
    for (const color of ["work", "allocation", "full-leave", "half-leave"]) {
      assert.match(html, new RegExp(`--fc-event-color:var\\(--calendar-${color}\\)`));
    }
  }
});
