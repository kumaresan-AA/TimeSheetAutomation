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
  Chip,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from "@mui/material";
import { PageHeader } from "../components/Shared";

export function WeeklyUtilization({ rows }) {
  return (
    <>
      <PageHeader
        title="Weekly Utilization"
        subtitle="Equivalent of the weekly utilization tracker."
      />
      <Grid container spacing={3}>
        <Grid size={{ xs: 12 }}>
          <Card>
            <CardContent>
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
              <Table>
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
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </>
  );
}
