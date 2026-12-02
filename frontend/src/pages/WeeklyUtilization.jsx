import { useEffect, useState } from "react";
import {
  AssessmentRounded,
  FileDownloadRounded,
  RefreshRounded,
} from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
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
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { downloadWorkbook, getApiErrorMessage, api } from "../api";
import { Metrics, PageHeader } from "../components/Shared";

function currentWeekRange() {
  const today = new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const friday = new Date(monday);
  friday.setDate(monday.getDate() + 4);
  const toDateString = (value) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  return {
    start_date: toDateString(monday),
    end_date: toDateString(friday),
    employee_id: "",
    process: "",
  };
}

function reportParams(filters) {
  const params = {
    start_date: filters.start_date,
    end_date: filters.end_date,
  };
  if (filters.employee_id) params.employee_id = filters.employee_id;
  if (filters.process) params.process = filters.process;
  return params;
}

function filtersMatch(left, right) {
  return (
    left &&
    right &&
    left.start_date === right.start_date &&
    left.end_date === right.end_date &&
    left.employee_id === right.employee_id &&
    left.process === right.process
  );
}

export function WeeklyUtilization({
  users = [],
  processes = [],
  notify,
}) {
  const [filters, setFilters] = useState(currentWeekRange);
  const [appliedFilters, setAppliedFilters] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  const activeEmployees = users.filter(
    (item) => item.active && item.role === "USER",
  );
  const activeProcesses = processes.filter((item) => item.active);
  const hasUnappliedFilters = !filtersMatch(filters, appliedFilters);

  async function loadReport(nextFilters) {
    setError("");
    if (!nextFilters.start_date || !nextFilters.end_date) {
      setError("Select both a start date and an end date.");
      return;
    }
    if (nextFilters.start_date > nextFilters.end_date) {
      setError("The start date must be on or before the end date.");
      return;
    }

    setLoading(true);
    try {
      const response = await api.get("/reports/weekly-utilization", {
        params: reportParams(nextFilters),
      });
      setRows(Array.isArray(response.data) ? response.data : []);
      setAppliedFilters({ ...nextFilters });
    } catch (err) {
      setError(
        await getApiErrorMessage(
          err,
          "Unable to load the utilization report.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReport(filters);
  }, []);

  async function exportReport() {
    if (!appliedFilters || hasUnappliedFilters) return;
    setError("");
    setExporting(true);
    try {
      await downloadWorkbook(
        "/reports/weekly-utilization/export",
        reportParams(appliedFilters),
      );
      notify?.("Utilization workbook downloaded");
    } catch (err) {
      setError(
        await getApiErrorMessage(
          err,
          "Unable to export the utilization workbook.",
        ),
      );
    } finally {
      setExporting(false);
    }
  }

  const scheduledCapacity = rows.reduce(
    (sum, row) => sum + Number(row.scheduled_capacity || 0),
    0,
  );
  const availableCapacity = rows.reduce(
    (sum, row) => sum + Number(row.available_capacity || 0),
    0,
  );
  const leaveHours = rows.reduce(
    (sum, row) => sum + Number(row.leave_hours || 0),
    0,
  );
  const actual = rows.reduce(
    (sum, row) => sum + Number(row.actual_hours || 0),
    0,
  );
  const validUtilizations = rows
    .map((row) => row.utilization)
    .filter((value) => value !== null && Number.isFinite(Number(value)))
    .map(Number);
  const averageUtilization = validUtilizations.length
    ? validUtilizations.reduce((sum, value) => sum + value, 0) /
      validUtilizations.length
    : 0;

  return (
    <>
      <PageHeader
        title="Weekly Utilization"
        subtitle="Review scheduled capacity, leave, and recorded hours for a selected date range."
      />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Stack spacing={2}>
            <Stack
              direction={{ xs: "column", lg: "row" }}
              spacing={2}
              sx={{ alignItems: { xs: "stretch", sm: "center" } }}
            >
              <TextField
                type="date"
                label="Start date"
                slotProps={{ inputLabel: { shrink: true } }}
                value={filters.start_date}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    start_date: event.target.value,
                  })
                }
              />
              <TextField
                type="date"
                label="End date"
                slotProps={{ inputLabel: { shrink: true } }}
                value={filters.end_date}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    end_date: event.target.value,
                  })
                }
              />
              <TextField
                select
                label="Employee"
                value={filters.employee_id}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    employee_id: event.target.value,
                  })
                }
              >
                <MenuItem value="">All employees</MenuItem>
                {activeEmployees.map((employee) => (
                  <MenuItem key={employee.id} value={employee.id}>
                    {employee.name}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Process"
                value={filters.process}
                onChange={(event) =>
                  setFilters({
                    ...filters,
                    process: event.target.value,
                  })
                }
              >
                <MenuItem value="">All processes</MenuItem>
                {activeProcesses.map((process) => (
                  <MenuItem key={process.id} value={process.name}>
                    {process.name}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="contained"
                startIcon={
                  loading ? (
                    <CircularProgress color="inherit" size={18} />
                  ) : (
                    <RefreshRounded />
                  )
                }
                disabled={loading || exporting}
                onClick={() => loadReport(filters)}
              >
                {loading ? "Loading..." : "Generate Report"}
              </Button>
            </Stack>
            <Box>
              <Button
                variant="outlined"
                startIcon={
                  exporting ? (
                    <CircularProgress color="inherit" size={18} />
                  ) : (
                    <FileDownloadRounded />
                  )
                }
                disabled={
                  loading ||
                  exporting ||
                  rows.length === 0 ||
                  hasUnappliedFilters
                }
                onClick={exportReport}
              >
                {exporting ? "Exporting..." : "Export Full Workbook"}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
      <Metrics
        items={[
          ["Team members", rows.length],
          ["Scheduled capacity", scheduledCapacity.toFixed(1)],
          ["Leave hours", leaveHours.toFixed(1)],
          ["Available capacity", availableCapacity.toFixed(1)],
          ["Actual hours", actual.toFixed(1)],
          ["Average utilization", `${averageUtilization.toFixed(1)}%`],
        ]}
      />
      <Grid container spacing={3}>
        <Grid size={{ xs: 12 }}>
          <Card className="chart-card">
            <CardContent>
              <Box className="chart-heading">
                <Box>
                  <Typography className="summary-card-eyebrow">
                    CAPACITY OVERVIEW
                  </Typography>
                  <Typography className="summary-card-title">
                    Available vs. actual hours
                  </Typography>
                </Box>
                <Chip
                  className="process-chip"
                  icon={<AssessmentRounded />}
                  label={`${rows.length} team members`}
                  size="small"
                />
              </Box>
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={rows}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="employee" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="available_capacity"
                    name="Available"
                    fill="#173b67"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="actual_hours"
                    name="Actual"
                    fill="#0e9f9a"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12 }}>
          <Card>
            <CardContent>
              <Box className="table-toolbar">
                <Box>
                  <Typography className="summary-card-eyebrow">
                    STATUS REVIEW
                  </Typography>
                  <Typography className="summary-card-title">
                    Utilization by employee
                  </Typography>
                </Box>
              </Box>
              <TableContainer className="page-table-container">
                <Table className="data-table weekly-table">
                  <TableHead>
                    <TableRow>
                      {[
                        "Employee",
                        "Process",
                        "Scheduled",
                        "Full-day leave",
                        "Half-day leave",
                        "Leave hours",
                        "Available",
                        "Actual",
                        "Missing / Extra",
                        "Utilization",
                        "Status",
                      ].map((heading) => (
                        <TableCell key={heading}>{heading}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.length === 0 && !loading ? (
                      <TableRow>
                        <TableCell colSpan={11} align="center">
                          No utilization records match these filters.
                        </TableCell>
                      </TableRow>
                    ) : (
                      rows.map((row) => (
                        <TableRow key={row.employee_id}>
                          <TableCell>
                            <b>{row.employee}</b>
                          </TableCell>
                          <TableCell>{row.process}</TableCell>
                          <TableCell>{row.scheduled_capacity}</TableCell>
                          <TableCell>{row.full_day_leaves}</TableCell>
                          <TableCell>{row.half_day_leaves}</TableCell>
                          <TableCell>{row.leave_hours}</TableCell>
                          <TableCell>{row.available_capacity}</TableCell>
                          <TableCell>{row.actual_hours}</TableCell>
                          <TableCell>{row.missing_extra_hours}</TableCell>
                          <TableCell>
                            {row.utilization === null
                              ? "N/A"
                              : `${Number(row.utilization).toFixed(2)}%`}
                          </TableCell>
                          <TableCell>
                            <Chip
                              label={row.status}
                              color={
                                row.status === "ABOVE_CAPACITY"
                                  ? "warning"
                                  : row.status === "ON_TRACK"
                                    ? "success"
                                    : row.status === "ON_LEAVE"
                                      ? "info"
                                      : "default"
                              }
                              size="small"
                            />
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </>
  );
}
