import { useEffect, useState } from "react";
import {
  AccessTimeRounded,
  LogoutRounded,
  ShieldRounded,
} from "@mui/icons-material";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import { api } from "../api";
import { EntryDialog } from "./EntryDialog";
import { EntriesTable } from "./Shared";
import { Timesheet } from "../pages/Timesheet";
import { Team } from "../pages/Team";
import { MySummary } from "../pages/MySummary";
import { WeeklyTimesheet } from "../pages/WeeklyTimesheet";
import { WeeklyUtilization } from "../pages/WeeklyUtilization";
import { MasterPage } from "../pages/MasterPage";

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
    weeklyUtilization: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [entryDialog, setEntryDialog] = useState(null);
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true);
    setLoadError("");
    try {
      const params = user.role === "USER" ? { user_id: user.id } : {};
      const [
        funds,
        tasks,
        clients,
        processes,
        groups,
        users,
        entries,
        weekly,
        utilization,
      ] = await Promise.all([
        api.get("/funds"),
        api.get("/tasks"),
        api.get("/clients"),
        api.get("/processes"),
        api.get("/allocation-groups"),
        api.get("/users"),
        api.get("/entries", { params }),
        api.get("/reports/weekly-timesheet"),
        api.get("/reports/weekly-utilization"),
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
        weeklyUtilization: Array.isArray(utilization.data)
          ? utilization.data
          : [],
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
              Confirm FastAPI is running at http://127.0.0.1:8000.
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
          ["timesheet", "My Timesheet"],
          ["my-summary", "My Summary"],
        ]
      : user.role === "MANAGER"
        ? [
            ["team", "Team Timesheets"],
            ["weekly-timesheet", "Weekly Timesheet"],
            ["weekly-utilization", "Weekly Utilization"],
          ]
        : [
            ["funds", "Funds"],
            ["tasks", "Tasks"],
            ["clients", "Clients"],
            ["processes", "Processes"],
            ["allocation-groups", "Allocation Groups"],
            ["all-entries", "All Entries"],
            ["weekly-timesheet", "Weekly Timesheet"],
            ["weekly-utilization", "Weekly Utilization"],
          ];

  return (
    <Box>
      <Box component="header" className="topbar">
        <Stack
          direction="row"
          spacing={1.25}
          sx={{ flexGrow: 1, alignItems: "center" }}
        >
          <Box className="topbar-mark">
            <AccessTimeRounded />
          </Box>
          <Box>
            <Typography variant="h6" fontWeight={900} sx={{ lineHeight: 1.1 }}>
              TimeTrack
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Time & Utilization Workspace
            </Typography>
          </Box>
          <Chip size="small" label="POC" color="secondary" sx={{ ml: 1 }} />
        </Stack>
        <Box className="topbar-user">
          <Avatar sx={{ width: 38, height: 38, bgcolor: "#173b67" }}>
            {user.name?.[0] || "U"}
          </Avatar>
          <Box className="topbar-user-copy">
            <b>{user.name}</b>
            <Typography variant="caption" display="block">
              {user.role}
            </Typography>
          </Box>
          <IconButton onClick={logout} aria-label="Sign out">
            <LogoutRounded />
          </IconButton>
        </Box>
      </Box>
      <Box component="aside" className="sidebar">
        <Typography variant="overline">WORKSPACE</Typography>
        {navigation.map(([key, label]) => (
          <Button
            key={key}
            className={page === key ? "selected" : ""}
            onClick={() => setPage(key)}
          >
            {label}
          </Button>
        ))}
        <Paper className="role-note">
          <ShieldRounded />
          {user.role === "MANAGER"
            ? "Read-only access to all users"
            : user.role === "ADMIN"
              ? "Master-data administration"
              : "Your timesheet only"}
        </Paper>
      </Box>
      <Box component="main" className="content">
        {page === "timesheet" && (
          <Timesheet
            user={user}
            data={data}
            edit={setEntryDialog}
            reload={load}
            notify={setNotice}
          />
        )}
        {page === "my-summary" && (
          <MySummary user={user} rows={data.weeklyTimesheet} />
        )}
        {page === "team" && <Team data={data} />}
        {page === "all-entries" && <EntriesTable rows={data.entries} />}
        {page === "weekly-timesheet" && (
          <WeeklyTimesheet rows={data.weeklyTimesheet} />
        )}
        {page === "weekly-utilization" && (
          <WeeklyUtilization rows={data.weeklyUtilization} />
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
