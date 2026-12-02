import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import classicThemePlugin from "@fullcalendar/react/themes/classic";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "@fullcalendar/react/themes/classic/palette.css";
import {
  ChevronLeftRounded,
  ChevronRightRounded,
  TodayRounded,
} from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { api, getApiErrorMessage } from "../api";
import { PageHeader } from "../components/Shared";

function formatLocalDate(value) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatHours(value) {
  const hours = Number(value);
  if (!Number.isFinite(hours)) return "0";
  return Number.isInteger(hours)
    ? String(hours)
    : hours.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function readableDate(value) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value || "—";
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

function eventTitle(event, role) {
  const employee =
    role === "USER" ? "" : `${event.employee_name || "Employee"} · `;
  if (event.event_type === "LEAVE") {
    return `${employee}${event.leave_label || "Leave"}`;
  }
  const workLabel =
    event.fund_code ||
    event.allocation_group_name ||
    event.fund_name ||
    "General";
  return `${employee}${workLabel} · ${formatHours(event.hours)}h`;
}

function eventColor(event) {
  if (event.event_type === "LEAVE") {
    return event.leave_type === "FULL_DAY" ? "#c43d4d" : "#dc7a24";
  }
  return event.fund_id ? "#2873c8" : "#7952a8";
}

function eventDetails(event) {
  if (!event) return [];
  const details = [
    ["Employee", event.employee_name || "—"],
    ["Date", readableDate(event.date)],
    [
      event.event_type === "LEAVE" ? "Leave hours" : "Recorded hours",
      `${formatHours(event.hours)} hours`,
    ],
  ];

  if (event.event_type === "LEAVE") {
    details.push(
      ["Leave type", event.leave_label || "Leave"],
      ["Notes", event.leave_notes || "—"],
    );
    return details;
  }

  details.push(
    [
      "Fund / allocation group",
      event.fund_name
        ? [event.fund_code, event.fund_name].filter(Boolean).join(" · ")
        : event.allocation_group_name || "General",
    ],
    ["Task", event.task_name || "—"],
    ["Client", event.client_name || "—"],
    ["Process supported", event.process_supported || "—"],
    ["Work type", event.work_type || "—"],
    ["Comments", event.comments || "—"],
  );
  return details;
}

export function CalendarPage({ user }) {
  const calendarRef = useRef(null);
  const [visibleRange, setVisibleRange] = useState(null);
  const [viewType, setViewType] = useState("dayGridMonth");
  const [viewTitle, setViewTitle] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [fundId, setFundId] = useState("");
  const [process, setProcess] = useState("");
  const [calendarData, setCalendarData] = useState({
    scope: "",
    employees: [],
    funds: [],
    processes: [],
    events: [],
    daily_totals: [],
  });
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const onDatesSet = useCallback((info) => {
    const endExclusive = info.end;
    const lastVisibleDay = new Date(
      endExclusive.getFullYear(),
      endExclusive.getMonth(),
      endExclusive.getDate() - 1,
    );
    const nextRange = {
      start_date: formatLocalDate(info.start),
      end_date: formatLocalDate(lastVisibleDay),
    };
    setViewTitle(info.view.title);
    setViewType(info.view.type);
    setVisibleRange((current) =>
      current?.start_date === nextRange.start_date &&
      current?.end_date === nextRange.end_date
        ? current
        : nextRange,
    );
  }, []);

  useEffect(() => {
    if (!visibleRange) return undefined;
    const controller = new AbortController();
    const params = { ...visibleRange };
    if (employeeId) params.employee_id = employeeId;
    if (fundId) params.fund_id = fundId;
    if (process) params.process = process;

    setLoading(true);
    setError("");
    api
      .get("/calendar", { params, signal: controller.signal })
      .then(({ data }) => {
        setCalendarData({
          scope: data.scope || "",
          employees: Array.isArray(data.employees) ? data.employees : [],
          funds: Array.isArray(data.funds) ? data.funds : [],
          processes: Array.isArray(data.processes) ? data.processes : [],
          events: Array.isArray(data.events) ? data.events : [],
          daily_totals: Array.isArray(data.daily_totals)
            ? data.daily_totals
            : [],
        });
      })
      .catch(async (requestError) => {
        if (controller.signal.aborted) return;
        const message = await getApiErrorMessage(
          requestError,
          "Unable to load calendar data.",
        );
        if (controller.signal.aborted) return;
        setCalendarData((current) => ({
          ...current,
          events: [],
          daily_totals: [],
        }));
        setError(message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [visibleRange, employeeId, fundId, process]);

  const events = useMemo(
    () =>
      calendarData.events.map((event) => ({
        id: event.event_id,
        title: eventTitle(event, user.role),
        start: event.date,
        allDay: true,
        backgroundColor: eventColor(event),
        borderColor: eventColor(event),
        extendedProps: event,
      })),
    [calendarData.events, user.role],
  );

  function changeView(nextView) {
    calendarRef.current?.getApi().changeView(nextView);
  }

  function navigateCalendar(action) {
    const calendar = calendarRef.current?.getApi();
    if (calendar) calendar[action]();
  }

  const title =
    user.role === "USER"
      ? "My Calendar"
      : user.role === "MANAGER"
        ? "Team Calendar"
        : "Organization Calendar";
  const showEmployeeFilter = user.role === "MANAGER" || user.role === "ADMIN";
  const detailRows = eventDetails(selectedEvent);

  return (
    <Box className="calendar-page">
      <PageHeader
        title={title}
        subtitle="Review recorded work and leave from the timesheet."
      />

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Card className="calendar-controls-card">
        <CardContent>
          <Stack spacing={2}>
            <Stack
              className="calendar-toolbar"
              direction={{ xs: "column", sm: "row" }}
              spacing={1.5}
            >
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <Button
                  aria-label="Previous period"
                  variant="outlined"
                  onClick={() => navigateCalendar("prev")}
                >
                  <ChevronLeftRounded />
                </Button>
                <Button
                  aria-label="Next period"
                  variant="outlined"
                  onClick={() => navigateCalendar("next")}
                >
                  <ChevronRightRounded />
                </Button>
                <Button
                  startIcon={<TodayRounded />}
                  variant="outlined"
                  onClick={() => navigateCalendar("today")}
                >
                  Today
                </Button>
              </Stack>
              <Typography
                className="calendar-view-title"
                variant="h6"
                aria-live="polite"
              >
                {viewTitle}
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button
                  variant={
                    viewType === "dayGridMonth" ? "contained" : "outlined"
                  }
                  onClick={() => changeView("dayGridMonth")}
                >
                  Month
                </Button>
                <Button
                  variant={
                    viewType === "timeGridWeek" ? "contained" : "outlined"
                  }
                  onClick={() => changeView("timeGridWeek")}
                >
                  Week
                </Button>
              </Stack>
            </Stack>

            <Stack
              className="calendar-filters"
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
            >
              {showEmployeeFilter && (
                <TextField
                  select
                  label="Employee"
                  value={employeeId}
                  onChange={(event) => setEmployeeId(event.target.value)}
                >
                  <MenuItem value="">All employees</MenuItem>
                  {calendarData.employees.map((employee) => (
                    <MenuItem key={employee.id} value={employee.id}>
                      {employee.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              {showEmployeeFilter && (
                <TextField
                  select
                  label="Fund"
                  value={fundId}
                  onChange={(event) => setFundId(event.target.value)}
                >
                  <MenuItem value="">All funds</MenuItem>
                  {calendarData.funds.map((fund) => (
                    <MenuItem key={fund.id} value={fund.id}>
                      {[fund.code, fund.name].filter(Boolean).join(" · ")}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              {showEmployeeFilter && calendarData.processes.length > 0 && (
                <TextField
                  select
                  label="Process"
                  value={process}
                  onChange={(event) => setProcess(event.target.value)}
                >
                  <MenuItem value="">All processes</MenuItem>
                  {calendarData.processes.map((processName) => (
                    <MenuItem key={processName} value={processName}>
                      {processName}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <Stack className="calendar-legend" direction="row" spacing={1}>
                <Chip
                  size="small"
                  label="Work"
                  className="calendar-legend-work"
                />
                <Chip
                  size="small"
                  label="Full-day leave"
                  className="calendar-legend-full-leave"
                />
                <Chip
                  size="small"
                  label="Half-day leave"
                  className="calendar-legend-half-leave"
                />
                <Chip
                  size="small"
                  label="Allocation group"
                  className="calendar-legend-allocation"
                />
              </Stack>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Card className="calendar-grid-card">
        <CardContent>
          {loading && (
            <Box className="calendar-loading" role="status">
              <CircularProgress size={22} />
              <Typography>Loading calendar...</Typography>
            </Box>
          )}
          <Box className={loading ? "calendar-loading-dimmed" : ""}>
            <FullCalendar
              ref={calendarRef}
              plugins={[
                dayGridPlugin,
                timeGridPlugin,
                interactionPlugin,
                classicThemePlugin,
              ]}
              initialView="dayGridMonth"
              headerToolbar={false}
              datesSet={onDatesSet}
              events={events}
              eventClick={(info) => setSelectedEvent(info.event.extendedProps)}
              eventDidMount={(info) => {
                info.el.title = info.event.title;
              }}
              dayMaxEvents={2}
              height="auto"
              noEventsContent="No work or leave events in this range."
              firstDay={1}
              fixedWeekCount={false}
            />
          </Box>
        </CardContent>
      </Card>

      <Card className="calendar-totals-card">
        <CardContent>
          <Typography variant="h6" fontWeight={800} mb={2}>
            Daily totals
          </Typography>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  {user.role !== "USER" && <TableCell>Employee</TableCell>}
                  <TableCell>Recorded hours</TableCell>
                  <TableCell>Leave hours</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {calendarData.daily_totals.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={user.role === "USER" ? 3 : 4}
                      align="center"
                    >
                      {loading ? "Loading totals..." : "No daily totals."}
                    </TableCell>
                  </TableRow>
                ) : (
                  calendarData.daily_totals.map((row) => (
                    <TableRow key={`${row.date}-${row.user_id}`}>
                      <TableCell>{readableDate(row.date)}</TableCell>
                      {user.role !== "USER" && (
                        <TableCell>{row.employee_name || "—"}</TableCell>
                      )}
                      <TableCell>
                        {formatHours(row.recorded_hours)} hours
                      </TableCell>
                      <TableCell>
                        {formatHours(row.leave_hours)} hours
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        fullWidth
        maxWidth="sm"
        slotProps={{
          paper: { className: "portal-dialog calendar-event-dialog" },
        }}
      >
        <DialogTitle>
          {selectedEvent?.event_type === "LEAVE"
            ? selectedEvent.leave_label || "Leave details"
            : "Work entry details"}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5} className="calendar-event-details">
            {detailRows.map(([label, value]) => (
              <Box key={label} className="calendar-event-detail">
                <Typography color="text.secondary">{label}</Typography>
                <Typography
                  sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {value}
                </Typography>
              </Box>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSelectedEvent(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
