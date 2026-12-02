import { Alert, Grid } from "@mui/material";
import { Metrics, PageHeader, SummaryList } from "../components/Shared";

export function MySummary({ user, rows }) {
  const row = rows.find((item) => item.employee_id === user.id);
  if (!row) return <Alert severity="info">No summary is available.</Alert>;
  return (
    <>
      <PageHeader
        title="My Summary"
        subtitle="Employee utilization, task and fund summary."
      />
      <Metrics
        items={[
          ["Expected", row.expected_hours],
          ["Recorded", row.recorded_hours],
          ["Extra / Missing", row.extra_missing_hours],
          [
            "Utilization",
            row.utilization === null
              ? "N/A"
              : `${Number(row.utilization).toFixed(2)}%`,
          ],
        ]}
      />
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}>
          <SummaryList title="Task Level View" rows={row.task_level || []} />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <SummaryList title="Fund Level View" rows={row.fund_level || []} />
        </Grid>
      </Grid>
    </>
  );
}
