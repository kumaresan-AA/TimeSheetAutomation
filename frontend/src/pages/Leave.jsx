import { useEffect, useState } from "react";
import { DeleteRounded } from "@mui/icons-material";
import {
  Alert,
  Button,
  Card,
  CardContent,
  Chip,
  Grid,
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
  Typography,
} from "@mui/material";

import { api } from "../api";
import { PageHeader } from "../components/Shared";

const today = new Date().toISOString().slice(0, 10);

const LEAVE_OPTIONS = {
  FULL_DAY: {
    label: "Full Day",
    hours: 8,
  },
  HALF_DAY: {
    label: "Half Day",
    hours: 4,
  },
};

export function LeavePage({
  user,
  users,
  reload,
  notify,
}) {
  const canSelectUser = user.role !== "USER";

  const activeUsers = users.filter(
    (item) =>
      item.active &&
      item.role === "USER",
  );

  const [form, setForm] = useState({
    user_id: user.id,
    leave_date: today,
    leave_type: "FULL_DAY",
  });

  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const selectedEmployee = canSelectUser
    ? activeUsers.find((item) => item.id === Number(form.user_id))
    : user;
  const dailyCapacity = Math.min(
    Number(selectedEmployee?.daily_capacity) || 8,
    8,
  );
  const halfDayCapacity = dailyCapacity / 2;
  const formatCapacityHours = (hours) =>
    Number(hours).toFixed(2).replace(/\.?0+$/, "");

  async function loadLeaves() {
    setError("");

    try {
      const response = await api.get(
        "/leaves",
        {
          params: canSelectUser
            ? {}
            : {
                user_id: user.id,
              },
        },
      );

      setRows(
        Array.isArray(response.data)
          ? response.data
          : [],
      );
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          err.message ||
          "Unable to load leave records.",
      );
    }
  }

  useEffect(() => {
    loadLeaves();
  }, [user.id, user.role]);

  useEffect(() => {
    if (!canSelectUser) {
      setForm((current) => ({
        ...current,
        user_id: user.id,
      }));

      return;
    }

    const selectedUserExists =
      activeUsers.some(
        (item) =>
          item.id ===
          Number(form.user_id),
      );

    if (!selectedUserExists) {
      setForm((current) => ({
        ...current,
        user_id:
          activeUsers[0]?.id || "",
      }));
    }
  }, [
    canSelectUser,
    activeUsers,
    user.id,
    form.user_id,
  ]);

  async function saveLeave(event) {
    event.preventDefault();

    setSaving(true);
    setError("");

    const selectedOption =
      LEAVE_OPTIONS[form.leave_type];

    try {
      await api.post(
        "/leaves",
        {
          user_id: Number(
            form.user_id,
          ),
          leave_date:
            form.leave_date,
          hours:
            selectedOption.hours,
        },
      );

      notify(
        `${selectedOption.label} leave recorded`,
      );

      await loadLeaves();
      await reload();
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          err.message ||
          "Unable to save leave.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function removeLeave(row) {
    if (
      !window.confirm(
        `Delete leave for ${row.employee} on ${row.leave_date}?`,
      )
    ) {
      return;
    }

    setError("");
    try {
      await api.delete(`/leaves/${row.id}`);
      notify("Leave deleted");
      await loadLeaves();
      await reload();
    } catch (err) {
      setError(
        err.response?.data?.detail ||
          err.message ||
          "Unable to delete leave.",
      );
    }
  }

  function getLeaveLabel(row) {
    return row.leave_type === "FULL_DAY" ? "Full Day" : "Half Day";
  }

  return (
    <>
      <PageHeader
        title="Leave"
        subtitle={
          "Select Full Day or Half Day. Available capacity is reduced automatically."
        }
      />

      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
        >
          {error}
        </Alert>
      )}

      <Grid
        container
        spacing={3}
      >
        <Grid
          item
          xs={12}
          md={4}
        >
          <Card>
            <CardContent>
              <Typography
                variant="h6"
                fontWeight={900}
                mb={2}
              >
                Record leave
              </Typography>

              <Stack
                component="form"
                spacing={2}
                onSubmit={saveLeave}
              >
                {canSelectUser && (
                  <TextField
                    select
                    required
                    label="Employee"
                    value={form.user_id}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        user_id:
                          event.target
                            .value,
                      })
                    }
                  >
                    {activeUsers.map(
                      (item) => (
                        <MenuItem
                          key={item.id}
                          value={item.id}
                        >
                          {item.name}
                        </MenuItem>
                      ),
                    )}
                  </TextField>
                )}

                <TextField
                  type="date"
                  required
                  label="Leave date"
                  value={
                    form.leave_date
                  }
                  slotProps={{
                    inputLabel: {
                      shrink: true,
                    },
                  }}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      leave_date:
                        event.target
                          .value,
                    })
                  }
                />

                <TextField
                  select
                  required
                  label="Leave duration"
                  value={
                    form.leave_type
                  }
                  onChange={(event) =>
                    setForm({
                      ...form,
                      leave_type:
                        event.target
                          .value,
                    })
                  }
                >
                  <MenuItem value="FULL_DAY">
                    Full Day
                  </MenuItem>

                  <MenuItem value="HALF_DAY">
                    Half Day
                  </MenuItem>
                </TextField>

                {form.leave_type ===
                "FULL_DAY" ? (
                  <Alert severity="info">
                    Full Day removes{" "}
                    {formatCapacityHours(dailyCapacity)} hours from available
                    capacity. Do not enter working hours for this date.
                  </Alert>
                ) : (
                  <Alert severity="info">
                    Half Day removes{" "}
                    {formatCapacityHours(halfDayCapacity)} hours from available
                    capacity. Enter only the hours actually worked, up to{" "}
                    {formatCapacityHours(halfDayCapacity)} hours.
                  </Alert>
                )}

                <Button
                  type="submit"
                  variant="contained"
                  disabled={saving}
                >
                  {saving
                    ? "Saving..."
                    : "Save leave"}
                </Button>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid
          item
          xs={12}
          md={8}
        >
          <Card>
            <CardContent>
              <Typography
                variant="h6"
                fontWeight={900}
                mb={2}
              >
                Leave history
              </Typography>

              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>
                        Employee
                      </TableCell>

                      <TableCell>
                        Date
                      </TableCell>

                      <TableCell>
                        Duration
                      </TableCell>

                      <TableCell>
                        Capacity reduction
                      </TableCell>

                      <TableCell>
                        Actions
                      </TableCell>
                    </TableRow>
                  </TableHead>

                  <TableBody>
                    {rows.length ===
                    0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          align="center"
                        >
                          No leave recorded.
                        </TableCell>
                      </TableRow>
                    ) : (
                      rows.map((row) => (
                        <TableRow
                          key={row.id}
                        >
                          <TableCell>
                            {
                              row.employee
                            }
                          </TableCell>

                          <TableCell>
                            {
                              row.leave_date
                            }
                          </TableCell>

                          <TableCell>
                            <Chip
                              size="small"
                              color={
                                row.leave_type === "FULL_DAY"
                                  ? "primary"
                                  : "secondary"
                              }
                              label={getLeaveLabel(
                                row,
                              )}
                            />
                          </TableCell>

                          <TableCell>
                            {Number(
                              row.hours,
                            ).toFixed(
                              2,
                            )}{" "}
                            hours
                          </TableCell>

                          <TableCell>
                            <IconButton
                              color="error"
                              aria-label={`Delete leave for ${row.employee} on ${row.leave_date}`}
                              onClick={() => removeLeave(row)}
                            >
                              <DeleteRounded />
                            </IconButton>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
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