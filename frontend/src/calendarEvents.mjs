export function formatHours(value) {
  const hours = Number(value);
  if (!Number.isFinite(hours)) return "0";
  return Number.isInteger(hours)
    ? String(hours)
    : hours.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function toCalendarEvent(event, role) {
  const employee =
    role === "USER" ? "" : `${event.employee_name || "Employee"} · `;
  const isLeave = event.event_type === "LEAVE";
  const title = isLeave
    ? `${employee}${event.leave_label || "Leave"}`
    : `${employee}${event.fund_code || event.allocation_group_name || event.fund_name || "General"} · ${formatHours(event.hours)}h`;
  const color = isLeave
    ? event.leave_type === "FULL_DAY"
      ? "var(--calendar-full-leave)"
      : "var(--calendar-half-leave)"
    : event.fund_id
      ? "var(--calendar-work)"
      : "var(--calendar-allocation)";

  return {
    id: event.event_id,
    title,
    start: event.date,
    allDay: true,
    color,
    extendedProps: event,
  };
}
