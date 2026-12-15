import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import { api, downloadWorkbook, getApiErrorMessage } from "../api";
import { PageHeader } from "../components/Shared";

const MAX_BACKUP_BYTES = 128 * 1024 * 1024;

export function DatabaseBackup({ logout }) {
  const [file, setFile] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [restored, setRestored] = useState(false);

  async function download() {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await downloadWorkbook("/admin/database/backup", undefined, "timesheet-backup.sqlite");
      setSuccess("Backup downloaded. Store it securely outside this computer.");
    } catch (err) {
      setError(await getApiErrorMessage(err, "Unable to download the backup."));
    } finally {
      setBusy(false);
    }
  }

  function chooseFile(event) {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;
    setError("");
    setSuccess("");
    if (!/\.(sqlite|db|sql)$/i.test(selected.name)) {
      setError("Select a .sqlite backup, or a previous .sql backup from this application.");
      return;
    }
    if (selected.size > MAX_BACKUP_BYTES) {
      setError("Backup exceeds the 128 MB limit.");
      return;
    }
    setFile(selected);
    setConfirming(true);
  }

  async function restore() {
    setConfirming(false);
    setBusy(true);
    setError("");
    try {
      const response = await api.post("/admin/database/restore", file, {
        headers: { "Content-Type": "application/sql" },
        timeout: 120000,
      });
      setSuccess(
        `Database restored. Safety backup saved on the server as ${response.data.safety_backup}. Sign in again.`,
      );
      setRestored(true);
    } catch (err) {
      setError(await getApiErrorMessage(err, "Unable to restore the backup."));
    } finally {
      setBusy(false);
      setFile(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Database Backup"
        subtitle="Download or restore a complete database backup."
      />
      <Card>
        <CardContent>
          <Stack spacing={2} alignItems="flex-start">
            <Alert severity="warning">
              Backups contain all data, including passwords. Keep them private
              and store a copy outside this computer.
            </Alert>
            {error && <Alert severity="error">{error}</Alert>}
            {success && <Alert severity="success">{success}</Alert>}
            <Button variant="contained" disabled={busy || restored} onClick={download}>
              Download SQLite Backup
            </Button>
            <Button component="label" variant="outlined" disabled={busy || restored}>
              Import SQLite Backup
              <input hidden type="file" accept=".sqlite,.db,.sql" onChange={chooseFile} />
            </Button>
            {restored && <Button onClick={logout}>Sign in again</Button>}
            <Typography variant="body2" color="text.secondary">
              Import only trusted backups created by this application with the
              same database schema. Previous application .sql backups are also
              supported. A safety backup is saved before replacement.
            </Typography>
          </Stack>
        </CardContent>
      </Card>
      <Dialog open={confirming} onClose={() => setConfirming(false)}>
        <DialogTitle>Replace the database?</DialogTitle>
        <DialogContent>
          All current data will be replaced by {file?.name}. Changes made since
          that backup will be lost. All users will need to sign in again.
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={restore}>
            Restore database
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
