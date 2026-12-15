import { useEffect, useState } from "react";
import {
  AccountTreeRounded,
  AccessTimeRounded,
  AssessmentRounded,
  BusinessRounded,
  BackupRounded,
  CalendarMonthRounded,
  ChecklistRounded,
  CloseRounded,
  EventAvailableRounded,
  GroupsRounded,
  HomeWorkRounded,
  LogoutRounded,
  MenuRounded,
  PaidRounded,
  QueryStatsRounded,
  ShieldRounded,
  ViewWeekRounded,
} from "@mui/icons-material";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Drawer,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import { api } from "../api";
import { EntryDialog } from "./EntryDialog";
import { EntriesTable, Metrics, PageHeader } from "./Shared";
import { Timesheet } from "../pages/Timesheet";
import { Team } from "../pages/Team";
import { MySummary } from "../pages/MySummary";
import { WeeklyTimesheet } from "../pages/WeeklyTimesheet";
import { WeeklyUtilization } from "../pages/WeeklyUtilization";
import { MonthlyUtilization } from "../pages/MonthlyUtilization";
import { LeavePage } from "../pages/Leave";
import { MasterPage } from "../pages/MasterPage";
import { UsersPage } from "../pages/Users";
import { CalendarPage } from "../pages/Calendar";
import { DatabaseBackup } from "../pages/DatabaseBackup";

export function Portal({ user, logout }) {
  const defaultPage =
    user.role === "USER"
      ? "timesheet"
      : user.role === "MANAGER"
        ? "team"
        : "funds";
  const [page, setPage] = useState(defaultPage);
  const [data, setData] = useState({
    entries: [],
    funds: [],
    tasks: [],
    clients: [],
    processes: [],
    allocationGroups: [],
    users: [],
    weeklyTimesheet: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [entryDialog, setEntryDialog] = useState(null);
  const [notice, setNotice] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  async function load() {
    setLoading(true);
    setLoadError("");
    try {
      const params = user.role === "USER" ? { user_id: user.id } : {};
      const [funds, tasks, clients, processes, groups, users, entries, weekly] =
        await Promise.all([
          api.get("/funds"),
          api.get("/tasks"),
          api.get("/clients"),
          api.get("/processes"),
          api.get("/allocation-groups"),
          api.get("/users"),
          api.get("/entries", { params }),
          api.get("/reports/weekly-timesheet"),
        ]);
      setData({
        funds: Array.isArray(funds.data) ? funds.data : [],
        tasks: Array.isArray(tasks.data) ? tasks.data : [],
        clients: Array.isArray(clients.data) ? clients.data : [],
        processes: Array.isArray(processes.data) ? processes.data : [],
        allocationGroups: Array.isArray(groups.data) ? groups.data : [],
        users: Array.isArray(users.data) ? users.data : [],
        entries: Array.isArray(entries.data) ? entries.data : [],
        weeklyTimesheet: Array.isArray(weekly.data) ? weekly.data : [],
      });
    } catch (err) {
      setLoadError(
        err.response?.data?.detail ||
          err.message ||
          "Unable to load application data.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [user.id, user.role]);

  if (loading)
    return (
      <Box className="center-page">
        <CircularProgress />
        <Typography>Loading TimeTrack...</Typography>
      </Box>
    );
  if (loadError)
    return (
      <Box className="center-page">
        <Card sx={{ maxWidth: 620, width: "100%" }}>
          <CardContent sx={{ p: 4 }}>
            <Alert severity="error">{loadError}</Alert>
            <Typography variant="h5" fontWeight={900} mt={3}>
              Application data could not be loaded
            </Typography>
            <Typography color="text.secondary" my={2}>
              Confirm the configured API server is running and accessible.
            </Typography>
            <Stack direction="row" spacing={2}>
              <Button variant="contained" onClick={load}>
                Try again
              </Button>
              <Button onClick={logout}>Return to login</Button>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    );

  const navigation =
    user.role === "USER"
      ? [
          ["timesheet", "My Timesheet", CalendarMonthRounded],
          ["calendar", "My Calendar", CalendarMonthRounded],
          ["my-summary", "My Summary", QueryStatsRounded],
          ["monthly-utilization", "Monthly Utilization", AssessmentRounded],
          ["leave", "My Leave", EventAvailableRounded],
        ]
      : user.role === "MANAGER"
        ? [
            ["team", "Team Timesheets", GroupsRounded],
            ["calendar", "Team Calendar", CalendarMonthRounded],
            ["weekly-timesheet", "Weekly Timesheet", ViewWeekRounded],
            ["weekly-utilization", "Weekly Utilization", AssessmentRounded],
            ["monthly-utilization", "Monthly Utilization", AssessmentRounded],
            ["leave", "Team Leave", EventAvailableRounded],
          ]
        : [
            ["funds", "Funds", PaidRounded],
            ["calendar", "Organization Calendar", CalendarMonthRounded],
            ["users", "Users", GroupsRounded],
            ["database-backup", "Database Backup", BackupRounded],
            ["tasks", "Tasks", ChecklistRounded],
            ["clients", "Clients", BusinessRounded],
            ["processes", "Processes", AccountTreeRounded],
            ["allocation-groups", "Allocation Groups", HomeWorkRounded],
            ["all-entries", "All Entries", EventAvailableRounded],
            ["weekly-timesheet", "Weekly Timesheet", ViewWeekRounded],
            ["weekly-utilization", "Weekly Utilization", AssessmentRounded],
            ["monthly-utilization", "Monthly Utilization", AssessmentRounded],
            ["leave", "Team Leave", EventAvailableRounded],
          ];

  const activePage =
    navigation.find(([key]) => key === page)?.[1] || "Workspace";
  const today = new Intl.DateTimeFormat("en", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date());
  const entryMetrics = [
    ["Total entries", data.entries.length],
    [
      "Total hours",
      data.entries
        .reduce((total, entry) => total + (Number(entry.total_hrs) || 0), 0)
        .toFixed(2),
    ],
    ["Work days", new Set(data.entries.map((entry) => entry.work_date)).size],
    [
      "Fund groups",
      new Set(data.entries.map((entry) => entry.fund || "General")).size,
    ],
  ];

  function navigateTo(key) {
    setPage(key);
    setMobileNavOpen(false);
  }

  function navigationPanel() {
    return (
      <>
        <Box className="sidebar-brand">
          <Box className="brand-mark">
            <AccessTimeRounded />
          </Box>
          <Box>
            <Typography className="brand-name">LOCKWORK</Typography>
            <Typography className="brand-caption">WORKSPACE</Typography>
          </Box>
          <IconButton
            className="mobile-nav-close"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          >
            <CloseRounded />
          </IconButton>
        </Box>
        <Typography className="sidebar-label">YOUR WORKSPACE</Typography>
        <Box component="nav" className="sidebar-navigation">
          {navigation.map(([key, label, Icon]) => (
            <Button
              key={key}
              className={`nav-link ${page === key ? "selected" : ""}`}
              onClick={() => navigateTo(key)}
              startIcon={<Icon />}
            >
              {label}
            </Button>
          ))}
        </Box>
        <Box className="sidebar-bottom">
          <Paper className="role-note">
            <ShieldRounded />
            <Box>
              <Typography className="role-note-title">
                {user.role === "MANAGER"
                  ? "Manager access"
                  : user.role === "ADMIN"
                    ? "Admin workspace"
                    : "Personal workspace"}
              </Typography>
              <Typography className="role-note-copy">
                {user.role === "MANAGER"
                  ? "Read-only team access"
                  : user.role === "ADMIN"
                    ? "Manage masters and reports"
                    : "Only you can see your timesheet"}
              </Typography>
            </Box>
          </Paper>
          <Box className="sidebar-profile">
            <Avatar className="profile-avatar">{user.name?.[0] || "U"}</Avatar>
            <Box className="profile-copy">
              <Typography className="profile-name">{user.name}</Typography>
              <Typography className="profile-role">{user.role}</Typography>
            </Box>
            <IconButton
              aria-label="Sign out"
              title="Sign out"
              onClick={logout}
              className="sign-out-button"
            >
              <LogoutRounded />
            </IconButton>
          </Box>
        </Box>
      </>
    );
  }

  return (
    <Box className="portal-shell">
      <Box component="aside" className="sidebar">
        {navigationPanel()}
      </Box>
      <Drawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        className="mobile-navigation"
        slotProps={{ paper: { className: "mobile-navigation-paper" } }}
      >
        {navigationPanel()}
      </Drawer>
      <Box component="header" className="portal-topbar">
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <IconButton
            className="mobile-menu-button"
            aria-label="Open navigation"
            onClick={() => setMobileNavOpen(true)}
          >
            <MenuRounded />
          </IconButton>
          <Box className="breadcrumbs">
            <Typography className="breadcrumb-parent">Workspace</Typography>
            <Typography className="breadcrumb-divider">/</Typography>
            <Typography className="breadcrumb-current">{activePage}</Typography>
          </Box>
        </Stack>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <Box className="topbar-date">
            <CalendarMonthRounded />
            <Typography>{today}</Typography>
          </Box>
          <Box className="topbar-user">
            <Avatar className="topbar-avatar">{user.name?.[0] || "U"}</Avatar>
            <Box className="topbar-user-copy">
              <Typography className="topbar-user-name">{user.name}</Typography>
              <Typography className="topbar-user-role">{user.role}</Typography>
            </Box>
            <IconButton
              onClick={logout}
              aria-label="Sign out"
              title="Sign out"
              className="topbar-logout"
            >
              <LogoutRounded />
            </IconButton>
          </Box>
        </Stack>
      </Box>
      <Box component="main" className="portal-main">
        {page === "timesheet" && (
          <Timesheet
            user={user}
            data={data}
            edit={setEntryDialog}
            reload={load}
            notify={setNotice}
          />
        )}
        {page === "calendar" && <CalendarPage user={user} />}
        {page === "my-summary" && (
          <MySummary user={user} />
        )}
        {page === "team" && <Team data={data} />}
        {page === "all-entries" && (
          <>
            <PageHeader
              title="All Entries"
              subtitle="Browse time entries recorded across the workspace."
            />
            <Metrics items={entryMetrics} />
            <Card>
              <CardContent>
                <EntriesTable rows={data.entries} />
              </CardContent>
            </Card>
          </>
        )}
        {page === "weekly-timesheet" && (
          <WeeklyTimesheet rows={data.weeklyTimesheet} />
        )}
        {page === "weekly-utilization" && (
          <WeeklyUtilization
            users={data.users}
            processes={data.processes}
            notify={setNotice}
          />
        )}
        {page === "monthly-utilization" && (
          <MonthlyUtilization
            users={data.users}
            processes={data.processes}
            notify={setNotice}
          />
        )}
        {page === "leave" && (
          <LeavePage
            user={user}
            users={data.users}
            reload={load}
            notify={setNotice}
          />
        )}
        {page === "users" && (
          <UsersPage
            rows={data.users}
            processes={data.processes}
            reload={load}
            notify={setNotice}
          />
        )}
        {page === "database-backup" && user.role === "ADMIN" && (
          <DatabaseBackup logout={logout} />
        )}
        {[
          "funds",
          "tasks",
          "clients",
          "processes",
          "allocation-groups",
        ].includes(page) && (
          <MasterPage
            kind={page}
            rows={masterRows(page, data)}
            processes={data.processes}
            reload={load}
            notify={setNotice}
          />
        )}
      </Box>
      {entryDialog !== null && (
        <EntryDialog
          current={entryDialog.id ? entryDialog : null}
          user={user}
          funds={data.funds}
          tasks={data.tasks}
          clients={data.clients}
          processes={data.processes}
          allocationGroups={data.allocationGroups}
          close={() => setEntryDialog(null)}
          done={() => {
            setEntryDialog(null);
            setNotice("Timesheet entry saved");
            load();
          }}
        />
      )}
      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={2500}
        message={notice}
        onClose={() => setNotice("")}
      />
    </Box>
  );
}

function masterRows(kind, data) {
  if (kind === "funds") return data.funds;
  if (kind === "tasks") return data.tasks;
  if (kind === "clients") return data.clients;
  if (kind === "processes") return data.processes;
  return data.allocationGroups;
}
