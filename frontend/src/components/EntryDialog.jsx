import { useState } from "react";
import {
  Alert,
  Autocomplete,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  MenuItem,
  TextField,
} from "@mui/material";
import { api } from "../api";

export function EntryDialog({
  current,
  user,
  funds,
  tasks,
  clients,
  processes,
  allocationGroups,
  close,
  done,
}) {
  const [mode, setMode] = useState(
    current?.allocation_group_id ? "ALLOCATION_GROUP" : "FUND",
  );
  const [form, setForm] = useState(
    current
      ? { ...current }
      : {
          user_id: user.id,
          work_date: new Date().toISOString().slice(0, 10),
          total_hrs: 1,
          work_type: "GENERAL",
          fund_id: null,
          allocation_group_id: null,
          task_id: null,
          client_id: null,
          comments: "",
          process_supported: user.process,
        },
  );
  const [error, setError] = useState("");
  const activeFunds = funds.filter((item) => item.active);
  const activeTasks = tasks.filter((item) => item.active);
  const activeClients = clients.filter((item) => item.active);
  const activeProcesses = processes.filter((item) => item.active);
  const activeGroups = allocationGroups.filter((item) => item.active);
  const selectedFund =
    activeFunds.find((item) => item.id === Number(form.fund_id)) || null;
  const selectedGroup =
    activeGroups.find((item) => item.id === Number(form.allocation_group_id)) ||
    null;
  const selectedTask =
    activeTasks.find((item) => item.id === Number(form.task_id)) || null;
  const selectedClient =
    activeClients.find((item) => item.id === Number(form.client_id)) || null;
  const selectedProcess =
    activeProcesses.find(
      (item) => item.name === form.process_supported,
    ) || null;

  async function save() {
    setError("");
    const payload = {
      user_id: user.id,
      work_date: form.work_date,
      total_hrs: Number(form.total_hrs),
      work_type: form.work_type,
      fund_id: mode === "FUND" && form.fund_id ? Number(form.fund_id) : null,
      allocation_group_id:
        mode === "ALLOCATION_GROUP" && form.allocation_group_id
          ? Number(form.allocation_group_id)
          : null,
      task_id: Number(form.task_id),
      client_id: form.client_id ? Number(form.client_id) : null,
      comments: form.comments || "",
      process_supported: form.process_supported,
    };
    try {
      current
        ? await api.put(`/entries/${current.id}`, payload)
        : await api.post("/entries", payload);
      done();
    } catch (err) {
      setError(err.response?.data?.detail || "Unable to save entry.");
    }
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="md"
      slotProps={{ paper: { className: "portal-dialog" } }}
    >
      <DialogTitle>
        {current ? "Edit Time Entry" : "Add Time Entry"}
      </DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <Grid container spacing={2} sx={{ mt: 0.2 }}>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              fullWidth
              type="date"
              label="Date"
              slotProps={{ inputLabel: { shrink: true } }}
              value={form.work_date}
              onChange={(e) => setForm({ ...form, work_date: e.target.value })}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              fullWidth
              type="number"
              label="Total Hrs"
              value={form.total_hrs}
              slotProps={{
                htmlInput: {
                  min: 0.01,
                  max: Number(user.daily_capacity) || 7,
                  step: 0.25,
                },
              }}
              onChange={(e) => setForm({ ...form, total_hrs: e.target.value })}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              select
              fullWidth
              label="Allocation Type"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                setForm({ ...form, fund_id: null, allocation_group_id: null });
              }}
            >
              <MenuItem value="FUND">Specific Fund</MenuItem>
              <MenuItem value="ALLOCATION_GROUP">Allocation Group</MenuItem>
            </TextField>
          </Grid>
          {mode === "FUND" ? (
            <>
              <Grid size={{ xs: 12, md: 8 }}>
                <Autocomplete
                  options={activeFunds}
                  value={selectedFund}
                  getOptionLabel={(item) => `${item.code} - ${item.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  onChange={(_, fund) =>
                    setForm({
                      ...form,
                      fund_id: fund?.id || null,
                      work_type: fund?.fund_type || "GENERAL",
                      process_supported:
                        fund?.process_supported === "ALL"
                          ? user.process
                          : fund?.process_supported || user.process,
                    })
                  }
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Fund"
                      placeholder="Search by Fund ID or Fund Name"
                      required
                    />
                  )}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField
                  fullWidth
                  disabled
                  label="Fund ID"
                  value={selectedFund?.code || ""}
                />
              </Grid>
            </>
          ) : (
            <Grid size={{ xs: 12 }}>
              <Autocomplete
                options={activeGroups}
                value={selectedGroup}
                getOptionLabel={(item) => item.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                onChange={(_, group) =>
                  setForm({
                    ...form,
                    allocation_group_id: group?.id || null,
                    work_type: "GENERAL",
                    process_supported:
                      group?.process_supported === "ALL"
                        ? user.process
                        : group?.process_supported || user.process,
                  })
                }
                renderInput={(params) => (
                  <TextField {...params} label="Allocation Group" required />
                )}
              />
            </Grid>
          )}
          <Grid size={{ xs: 12, md: 6 }}>
            <Autocomplete
              options={activeTasks}
              value={selectedTask}
              getOptionLabel={(item) => item.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              onChange={(_, task) =>
                setForm({ ...form, task_id: task?.id || null })
              }
              renderInput={(params) => (
                <TextField {...params} label="Task" required />
              )}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <Autocomplete
              options={activeClients}
              value={selectedClient}
              getOptionLabel={(item) => item.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              onChange={(_, client) =>
                setForm({ ...form, client_id: client?.id || null })
              }
              renderInput={(params) => (
                <TextField {...params} label="Client Name" />
              )}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField fullWidth disabled label="Type" value={form.work_type} />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <Autocomplete
              options={activeProcesses}
              value={selectedProcess}
              getOptionLabel={(item) => item.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              onChange={(_, process) =>
                setForm({
                  ...form,
                  process_supported: process?.name || "",
                })
              }
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Process Supported"
                  required
                />
              )}
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth
              multiline
              rows={3}
              label="Comments"
              value={form.comments || ""}
              onChange={(e) => setForm({ ...form, comments: e.target.value })}
            />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>Cancel</Button>
        <Button variant="contained" onClick={save}>
          Save Entry
        </Button>
      </DialogActions>
    </Dialog>
  );
}
