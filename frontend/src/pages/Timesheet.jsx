import { AddRounded, DeleteRounded, EditRounded } from "@mui/icons-material";
import {
  Button,
  Card,
  CardContent,
  IconButton,
  Typography,
} from "@mui/material";
import { api } from "../api";
import { EntriesTable, Metrics, PageHeader } from "../components/Shared";

export function Timesheet({ data, edit, reload, notify }) {
  const total = data.entries.reduce(
    (sum, row) => sum + Number(row.total_hrs || 0),
    0,
  );
  async function remove(id) {
    if (!window.confirm("Delete this entry?")) return;
    await api.delete(`/entries/${id}`);
    notify("Entry deleted");
    reload();
  }
  return (
    <>
      <PageHeader
        title="My Timesheet"
        subtitle="Capture time using Admin-maintained dropdowns."
        action={
          <Button
            variant="contained"
            startIcon={<AddRounded />}
            onClick={() => edit({})}
          >
            Add time entry
          </Button>
        }
      />
      <Metrics
        items={[
          ["Total hours", total.toFixed(2)],
          [
            "Working days",
            new Set(data.entries.map((row) => row.work_date)).size,
          ],
          ["Available hours", "133.00"],
          ["Utilized capacity", `${((total / 133) * 100).toFixed(2)}%`],
        ]}
      />
      <Card>
        <CardContent>
          <Typography variant="h6" fontWeight={800} mb={2}>
            Timesheet entries
          </Typography>
          <EntriesTable
            rows={data.entries}
            actions={(row) => (
              <>
                <IconButton onClick={() => edit(row)} aria-label="Edit entry">
                  <EditRounded />
                </IconButton>
                <IconButton
                  color="error"
                  onClick={() => remove(row.id)}
                  aria-label="Delete entry"
                >
                  <DeleteRounded />
                </IconButton>
              </>
            )}
          />
        </CardContent>
      </Card>
    </>
  );
}
