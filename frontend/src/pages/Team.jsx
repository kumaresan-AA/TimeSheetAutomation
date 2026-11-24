import { useState } from "react";
import { Card, CardContent, MenuItem, TextField } from "@mui/material";
import { EntriesTable, Metrics, PageHeader } from "../components/Shared";

export function Team({ data }) {
  const [employeeId, setEmployeeId] = useState("");
  const rows = employeeId
    ? data.entries.filter((row) => String(row.user_id) === employeeId)
    : data.entries;
  return (
    <>
      <PageHeader
        title="Team Timesheets"
        subtitle="Manager read-only access to all users."
      />
      <Metrics
        items={[
          ["Employees", data.weeklyTimesheet.length],
          [
            "Recorded hours",
            data.weeklyTimesheet
              .reduce((sum, row) => sum + Number(row.recorded_hours || 0), 0)
              .toFixed(2),
          ],
          [
            "Above 100%",
            data.weeklyTimesheet.filter((row) => row.utilization > 100).length,
          ],
          ["Access", "Read only"],
        ]}
      />
      <Card>
        <CardContent>
          <TextField
            select
            size="small"
            label="Employee"
            value={employeeId}
            onChange={(event) => setEmployeeId(event.target.value)}
            sx={{ minWidth: 240, mb: 2 }}
          >
            <MenuItem value="">All users</MenuItem>
            {data.weeklyTimesheet.map((row) => (
              <MenuItem key={row.employee_id} value={String(row.employee_id)}>
                {row.employee}
              </MenuItem>
            ))}
          </TextField>
          <EntriesTable rows={rows} />
        </CardContent>
      </Card>
    </>
  );
}
