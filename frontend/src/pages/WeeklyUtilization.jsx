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
import {
  Card,
  CardContent,
  Box,
  Chip,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Metrics, PageHeader } from "../components/Shared";

export function WeeklyUtilization({ rows }) {
  const capacity = rows.reduce(
    (sum, row) => sum + Number(row.available_capacity || 0),
    0,
  );
  const actual = rows.reduce(
    (sum, row) => sum + Number(row.actual_hours || 0),
    0,
  );
  const averageUtilization = rows.length
    ? rows.reduce((sum, row) => sum + Number(row.utilization || 0), 0) /
      rows.length
    : 0;

  return (
    <>
      <PageHeader
        title="Weekly Utilization"
        subtitle="Equivalent of the weekly utilization tracker."
      />
      <Metrics
        items={[
          ["Team members", rows.length],
          ["Available capacity", capacity.toFixed(1)],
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
                    {rows.map((row) => (
                      <TableRow key={row.employee_id}>
                        <TableCell>
                          <b>{row.employee}</b>
                        </TableCell>
                        <TableCell>{row.process}</TableCell>
                        <TableCell>{row.available_capacity}</TableCell>
                        <TableCell>{row.actual_hours}</TableCell>
                        <TableCell>{row.missing_extra_hours}</TableCell>
                        <TableCell>{row.utilization}%</TableCell>
                        <TableCell>
                          <Chip
                            label={row.status}
                            color={
                              row.status === "ABOVE_CAPACITY"
                                ? "warning"
                                : row.status === "ON_TRACK"
                                  ? "success"
                                  : "default"
                            }
                          />
                        </TableCell>
                      </TableRow>
                    ))}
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
