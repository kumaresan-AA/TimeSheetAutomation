import { useEffect, useState } from "react";
import { FileDownloadRounded, RefreshRounded } from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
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
import { api, downloadWorkbook, getApiErrorMessage } from "../api";
import { PageHeader } from "../components/Shared";

function localDate(value) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function lastDay(month) {
  const [year, number] = month.split("-").map(Number);
  return localDate(new Date(year, number, 0));
}

function initialFilters() {
  const today = localDate(new Date());
  return {
    start_month: today.slice(0, 7),
    end_month: today.slice(0, 7),
    end_date: today,
    employee_id: "",
    process: "",
  };
}

function reportParams(filters) {
  const params = {
    start_date: `${filters.start_month}-01`,
    end_date: filters.end_date,
  };
  if (filters.employee_id) params.employee_id = filters.employee_id;
  if (filters.process) params.process = filters.process;
  return params;
}

export function MonthlyUtilization({ users = [], processes = [], notify }) {
  const [filters, setFilters] = useState(initialFilters);
  const [applied, setApplied] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const changed =
    !applied ||
    Object.keys(filters).some((key) => filters[key] !== applied[key]);

  async function loadReport(next) {
    setError("");
    if (
      !next.start_month ||
      !next.end_month ||
      !next.end_date ||
      next.start_month > next.end_month ||
      next.end_date.slice(0, 7) !== next.end_month
    ) {
      setError(
        "Select a valid month range and a reporting end date within the end month.",
      );
      return;
    }
    setLoading(true);
    try {
      const response = await api.get("/reports/monthly-utilization", {
        params: reportParams(next),
      });
      setRows(response.data);
      setApplied({ ...next });
    } catch (err) {
      setError(
        await getApiErrorMessage(
          err,
          "Unable to load the monthly utilization report.",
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
    if (changed) return;
    setError("");
    setExporting(true);
    try {
      await downloadWorkbook(
        "/reports/monthly-utilization/export",
        reportParams(applied),
      );
      notify?.("Monthly utilization workbook downloaded");
    } catch (err) {
      setError(
        await getApiErrorMessage(
          err,
          "Unable to export the monthly utilization workbook.",
        ),
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Monthly Utilization"
        subtitle="Review monthly capacity, leave, and recorded hours through the reporting end date."
      />
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Stack spacing={2}>
            <Stack direction={{ xs: "column", lg: "row" }} spacing={2}>
              <TextField
                type="month"
                label="Start month"
                slotProps={{ inputLabel: { shrink: true } }}
                value={filters.start_month}
                onChange={(event) =>
                  setFilters({ ...filters, start_month: event.target.value })
                }
              />
              <TextField
                type="month"
                label="End month"
                slotProps={{ inputLabel: { shrink: true } }}
                value={filters.end_month}
                onChange={(event) => {
                  const month = event.target.value;
                  const today = localDate(new Date());
                  setFilters({
                    ...filters,
                    end_month: month,
                    end_date: month
                      ? month === today.slice(0, 7)
                        ? today
                        : lastDay(month)
                      : "",
                  });
                }}
              />
              <TextField
                type="date"
                label="Reporting end date"
                slotProps={{
                  inputLabel: { shrink: true },
                  htmlInput: {
                    min: `${filters.end_month}-01`,
                    max: filters.end_month
                      ? lastDay(filters.end_month)
                      : undefined,
                  },
                }}
                value={filters.end_date}
                onChange={(event) =>
                  setFilters({ ...filters, end_date: event.target.value })
                }
              />
              <TextField
                select
                label="Employee"
                value={filters.employee_id}
                onChange={(event) =>
                  setFilters({ ...filters, employee_id: event.target.value })
                }
              >
                <MenuItem value="">All employees</MenuItem>
                {users
                  .filter(
                    (employee) => employee.active && employee.role === "USER",
                  )
                  .map((employee) => (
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
                  setFilters({ ...filters, process: event.target.value })
                }
              >
                <MenuItem value="">All processes</MenuItem>
                {processes
                  .filter((process) => process.active)
                  .map((process) => (
                    <MenuItem key={process.id} value={process.name}>
                      {process.name}
                    </MenuItem>
                  ))}
              </TextField>
              <Button
                variant="contained"
                disabled={loading || exporting}
                onClick={() => loadReport(filters)}
                startIcon={
                  loading ? (
                    <CircularProgress color="inherit" size={18} />
                  ) : (
                    <RefreshRounded />
                  )
                }
              >
                {loading ? "Loading..." : "Apply Filters"}
              </Button>
            </Stack>
            <Box>
              <Button
                variant="outlined"
                disabled={loading || exporting || changed || !rows.length}
                onClick={exportReport}
                startIcon={
                  exporting ? (
                    <CircularProgress color="inherit" size={18} />
                  ) : (
                    <FileDownloadRounded />
                  )
                }
              >
                {exporting ? "Exporting..." : "Export Excel"}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <Typography className="summary-card-title" sx={{ mb: 2 }}>
            Monthly utilization by employee
          </Typography>
          <TableContainer className="page-table-container">
            <Table className="data-table">
              <TableHead>
                <TableRow>
                  {[
                    "Employee",
                    "Process",
                    "Month",
                    "Available Capacity",
                    "Overutilized / (Unused) Capacity",
                    "% Utilization",
                    "Total Used Capacity",
                  ].map((heading) => (
                    <TableCell key={heading}>{heading}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {!loading && rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      No utilization records match these filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.flatMap((row) =>
                    row.months.map((month) => (
                      <TableRow key={`${row.employee_id}-${month.month}`}>
                        <TableCell>
                          <b>{row.employee}</b>
                        </TableCell>
                        <TableCell>{row.process}</TableCell>
                        <TableCell>{month.month}</TableCell>
                        <TableCell>
                          {Number(month.available_capacity).toFixed(1)}
                        </TableCell>
                        <TableCell>
                          {month.missing_extra_hours < 0
                            ? `(${Math.abs(month.missing_extra_hours).toFixed(1)})`
                            : Number(month.missing_extra_hours).toFixed(1)}
                        </TableCell>
                        <TableCell>
                          {month.utilization === null
                            ? "N/A"
                            : `${Number(month.utilization).toFixed(1)}%`}
                        </TableCell>
                        <TableCell>
                          {Number(month.recorded_hours).toFixed(1)}
                        </TableCell>
                      </TableRow>
                    )),
                  )
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    </>
  );
}
