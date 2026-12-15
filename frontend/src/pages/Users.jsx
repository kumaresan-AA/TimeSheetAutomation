import { useState } from "react";
import { AddRounded, DeleteRounded, EditRounded } from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from "@mui/material";
import { api } from "../api";
import { Metrics, PageHeader } from "../components/Shared";
import { newestFirst } from "../masterData.mjs";

function getUserForm(user, activeProcesses, activeManagers) {
  if (!user) {
    return {
      username: "",
      password: "",
      name: "",
      role: "USER",
      process: activeProcesses[0]?.name || "",
      daily_capacity: 8,
      active: true,
      manager_id: "",
    };
  }
  const processIsActive = activeProcesses.some(
    (process) => process.name === user.process,
  );
  return {
    username: user.username,
    password: "",
    name: user.name,
    role: user.role,
    process:
      user.process === "ALL" && ["MANAGER", "ADMIN"].includes(user.role)
        ? "ALL"
        : processIsActive
          ? user.process
          : "",
    daily_capacity: user.daily_capacity || 8,
    active: user.active,
    manager_id:
      user.role === "USER" &&
      activeManagers.some((manager) => manager.id === user.manager_id)
        ? user.manager_id
        : "",
  };
}

export function UsersPage({ rows, processes, reload, notify }) {
  const activeProcesses = processes.filter((process) => process.active);
  const activeManagers = rows.filter(
    (row) => row.active && row.role === "MANAGER",
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyUserId, setBusyUserId] = useState(null);
  const [form, setForm] = useState(() =>
    getUserForm(null, activeProcesses, activeManagers),
  );
  const processOptions =
    form.role === "USER"
      ? activeProcesses
      : [{ id: "ALL", name: "ALL" }, ...activeProcesses];

  function openDialog(user = null) {
    setError("");
    setEditingUser(user);
    setForm(getUserForm(user, activeProcesses, activeManagers));
    setDialogOpen(true);
  }

  function closeDialog() {
    if (busy) return;
    setDialogOpen(false);
    setEditingUser(null);
    setError("");
  }

  function changeRole(role) {
    const options =
      role === "USER"
        ? activeProcesses
        : [{ id: "ALL", name: "ALL" }, ...activeProcesses];
    const process = options.some((item) => item.name === form.process)
      ? form.process
      : role === "USER"
        ? activeProcesses[0]?.name || ""
        : "ALL";
    setForm({
      ...form,
      role,
      process,
      manager_id: role === "USER" ? form.manager_id : "",
    });
  }

  async function saveUser(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload = {
        ...form,
        password: form.password || null,
        daily_capacity: Number(form.daily_capacity),
        manager_id:
          form.role === "USER" && form.manager_id
            ? Number(form.manager_id)
            : null,
      };
      if (editingUser) {
        await api.put(`/users/${editingUser.id}`, payload);
      } else {
        await api.post("/users", payload);
      }
      setDialogOpen(false);
      setEditingUser(null);
      notify(editingUser ? "User updated" : "User added");
      await reload();
    } catch (err) {
      setError(
        err.response?.data?.detail || err.message || "Unable to save user.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function deleteUser(user) {
    if (
      !window.confirm(
        `Delete ${user.name}? Users with timesheet, leave, or assigned-user history must be reassigned or deactivated instead.`,
      )
    ) {
      return;
    }
    setPageError("");
    setBusyUserId(user.id);
    try {
      await api.delete(`/users/${user.id}`);
      notify("User deleted");
      await reload();
    } catch (err) {
      setPageError(
        err.response?.data?.detail || err.message || "Unable to delete user.",
      );
    } finally {
      setBusyUserId(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Add users, assign roles and processes, and manage account capacity and status."
        action={
          <Button
            variant="contained"
            startIcon={<AddRounded />}
            onClick={() => openDialog()}
          >
            Add user
          </Button>
        }
      />
      {pageError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {pageError}
        </Alert>
      )}
      <Metrics
        items={[
          ["Total users", rows.length],
          ["Active users", rows.filter((row) => row.active).length],
          ["Managers", rows.filter((row) => row.role === "MANAGER").length],
          ["Admins", rows.filter((row) => row.role === "ADMIN").length],
        ]}
      />
      <Card>
        <CardContent>
          <TableContainer className="page-table-container">
            <Table className="data-table master-data-table">
              <TableHead>
                <TableRow>
                  {[
                    "Name",
                    "Username",
                    "Role",
                    "Manager",
                    "Process",
                    "Daily capacity",
                    "Status",
                    "Actions",
                  ].map((heading) => (
                    <TableCell key={heading}>{heading}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {newestFirst(rows).map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <b>{row.name}</b>
                    </TableCell>
                    <TableCell>{row.username}</TableCell>
                    <TableCell>{row.role}</TableCell>
                    <TableCell>
                      {rows.find((manager) => manager.id === row.manager_id)
                        ?.name || "—"}
                    </TableCell>
                    <TableCell>{row.process}</TableCell>
                    <TableCell>
                      {Number(row.daily_capacity || 8).toFixed(2)} hrs
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={row.active ? "Active" : "Inactive"}
                        color={row.active ? "success" : "default"}
                        size="small"
                      />
                    </TableCell>
                    <TableCell>
                      <IconButton
                        aria-label={`Edit ${row.name}`}
                        onClick={() => openDialog(row)}
                      >
                        <EditRounded />
                      </IconButton>
                      <IconButton
                        aria-label={`Delete ${row.name}`}
                        color="error"
                        disabled={busyUserId === row.id}
                        onClick={() => deleteUser(row)}
                      >
                        {busyUserId === row.id ? (
                          <CircularProgress size={20} />
                        ) : (
                          <DeleteRounded />
                        )}
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
      {dialogOpen && (
        <Dialog
          open
          fullWidth
          maxWidth="sm"
          slotProps={{ paper: { className: "portal-dialog" } }}
        >
          <Box component="form" onSubmit={saveUser}>
            <DialogTitle>{editingUser ? "Edit User" : "Add User"}</DialogTitle>
            <DialogContent>
              <Stack spacing={2} mt={1}>
                {error && <Alert severity="error">{error}</Alert>}
                <TextField
                  label="Name"
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  required
                />
                <TextField
                  label="Username"
                  value={form.username}
                  onChange={(event) =>
                    setForm({ ...form, username: event.target.value })
                  }
                  required
                />
                <TextField
                  label={editingUser ? "New password (optional)" : "Password"}
                  type="password"
                  value={form.password}
                  onChange={(event) =>
                    setForm({ ...form, password: event.target.value })
                  }
                  required={!editingUser}
                  helperText={
                    editingUser
                      ? "Leave blank to keep the current password."
                      : ""
                  }
                />
                <TextField
                  select
                  label="Role"
                  value={form.role}
                  onChange={(event) => changeRole(event.target.value)}
                >
                  {["USER", "MANAGER", "ADMIN"].map((role) => (
                    <MenuItem key={role} value={role}>
                      {role}
                    </MenuItem>
                  ))}
                </TextField>
                {form.role === "USER" && (
                  <TextField
                    select
                    label="Manager"
                    value={form.manager_id}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        manager_id: event.target.value,
                      })
                    }
                    helperText="Only active MANAGER accounts can be assigned."
                  >
                    <MenuItem value="">No manager assigned</MenuItem>
                    {activeManagers.map((manager) => (
                      <MenuItem key={manager.id} value={manager.id}>
                        {manager.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
                <TextField
                  select
                  label="Process"
                  value={form.process}
                  onChange={(event) =>
                    setForm({ ...form, process: event.target.value })
                  }
                  required
                  helperText={
                    form.process === ""
                      ? "Choose an active process for this user."
                      : ""
                  }
                >
                  <MenuItem value="" disabled>
                    Choose a process
                  </MenuItem>
                  {processOptions.map((process) => (
                    <MenuItem key={process.id} value={process.name}>
                      {process.name}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  type="number"
                  label="Daily capacity (hours)"
                  value={form.daily_capacity}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      daily_capacity: event.target.value,
                    })
                  }
                  slotProps={{
                    htmlInput: { min: 0.01, max: 8, step: 0.25 },
                  }}
                  required
                />
                {editingUser && (
                  <TextField
                    select
                    label="Status"
                    value={String(form.active)}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        active: event.target.value === "true",
                      })
                    }
                  >
                    <MenuItem value="true">Active</MenuItem>
                    <MenuItem value="false">Inactive</MenuItem>
                  </TextField>
                )}
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={closeDialog} disabled={busy}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="contained"
                disabled={
                  busy ||
                  !form.process ||
                  (form.role === "USER" && activeProcesses.length === 0)
                }
              >
                {busy ? "Saving..." : editingUser ? "Save changes" : "Add user"}
              </Button>
            </DialogActions>
          </Box>
        </Dialog>
      )}
    </>
  );
}
