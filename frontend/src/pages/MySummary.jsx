import { useEffect, useState } from "react";
import { Alert, Button, CircularProgress, Grid } from "@mui/material";
import { api, getApiErrorMessage } from "../api";
import { Metrics, PageHeader, SummaryList } from "../components/Shared";
import {
  WeekSelector,
  addDays,
  getCurrentWeekStart,
} from "../components/WeekSelector";

export function MySummary({ user }) {
  const [weekStart, setWeekStart] = useState(getCurrentWeekStart);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const weekEnd = addDays(weekStart, 4);

  useEffect(() => {
    let active = true;

    async function loadSummary() {
      try {
        const response = await api.get("/reports/weekly-timesheet", {
          params: { start_date: weekStart, end_date: weekEnd },
        });
        if (!Array.isArray(response.data)) {
          throw new Error("The summary report returned an invalid response.");
        }
        if (active) {
          setResult({
            weekStart,
            userId: user.id,
            row: response.data.find((item) => item.employee_id === user.id),
          });
        }
      } catch (error) {
        const message = await getApiErrorMessage(
          error,
          "Unable to load the summary.",
        );
        if (active) setResult({ weekStart, userId: user.id, error: message });
      }
    }

    loadSummary();
    return () => {
      active = false;
    };
  }, [weekStart, weekEnd, user.id, attempt]);

  const currentResult =
    result?.weekStart === weekStart && result?.userId === user.id
      ? result
      : null;
  const row = currentResult?.row;

  return (
    <>
      <PageHeader
        title="My Summary"
        subtitle="Employee utilization, task and fund summary."
      />
      <WeekSelector weekStart={weekStart} setWeekStart={setWeekStart} />
      {!currentResult && <CircularProgress aria-label="Loading summary" />}
      {currentResult?.error && (
        <Alert
          severity="error"
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                setResult(null);
                setAttempt((value) => value + 1);
              }}
            >
              Retry
            </Button>
          }
        >
          {currentResult.error}
        </Alert>
      )}
      {currentResult && !currentResult.error && !row && (
        <Alert severity="info">No summary is available.</Alert>
      )}
      {row && (
        <>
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
              <SummaryList
                title="Task Level View"
                rows={row.task_level || []}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <SummaryList
                title="Fund Level View"
                rows={row.fund_level || []}
              />
            </Grid>
          </Grid>
        </>
      )}
    </>
  );
}
