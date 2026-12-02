import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  AddRounded,
  DeleteRounded,
  EditRounded,
  FileDownloadRounded,
  UploadFileRounded,
} from "@mui/icons-material";

import {
  Alert,
  Button,
  Card,
  CardContent,
  CircularProgress,
  IconButton,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

import {
  api,
  downloadWorkbook,
  getApiErrorMessage,
} from "../api";

import {
  EntriesTable,
  Metrics,
  PageHeader,
} from "../components/Shared";

import { BulkImportDialog } from "../components/BulkImportDialog";

function toLocalDateString(date) {
  const year =
    date.getFullYear();

  const month = String(
    date.getMonth() + 1,
  ).padStart(2, "0");

  const day = String(
    date.getDate(),
  ).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function mondayOf(value) {
  const date = new Date(
    `${value}T00:00:00`,
  );

  const day = date.getDay();

  const difference =
    day === 0
      ? -6
      : 1 - day;

  date.setDate(
    date.getDate() +
      difference,
  );

  return toLocalDateString(date);
}

function addDays(
  value,
  numberOfDays,
) {
  const date = new Date(
    `${value}T00:00:00`,
  );

  date.setDate(
    date.getDate() +
      numberOfDays,
  );

  return toLocalDateString(date);
}

function getCurrentWeekStart() {
  return mondayOf(
    toLocalDateString(
      new Date(),
    ),
  );
}

export function Timesheet({
  user,
  data,
  edit,
  reload,
  notify,
}) {
  const [bulkOpen, setBulkOpen] =
    useState(false);

  const [leaves, setLeaves] =
    useState([]);

  const [
    leaveError,
    setLeaveError,
  ] = useState("");

  const [
    exportError,
    setExportError,
  ] = useState("");

  const [
    exporting,
    setExporting,
  ] = useState(false);

  const [
    weekStart,
    setWeekStart,
  ] = useState(
    getCurrentWeekStart(),
  );

  const weekEnd = addDays(
    weekStart,
    4,
  );

  useEffect(() => {
    async function loadLeaves() {
      setLeaveError("");

      try {
        const response =
          await api.get(
            "/leaves",
            {
              params: {
                user_id:
                  user.id,
              },
            },
          );

        setLeaves(
          Array.isArray(
            response.data,
          )
            ? response.data
            : [],
        );
      } catch (error) {
        setLeaveError(
          error.response?.data
            ?.detail ||
            "Unable to load leave information.",
        );

        setLeaves([]);
      }
    }

    loadLeaves();
  }, [user.id]);

  const weekEntries =
    useMemo(
      () =>
        data.entries.filter(
          (row) =>
            row.work_date >=
              weekStart &&
            row.work_date <=
              weekEnd,
        ),
      [
        data.entries,
        weekStart,
        weekEnd,
      ],
    );

  const weekLeaves = useMemo(
    () =>
      leaves.filter(
        (row) =>
          row.leave_date >=
            weekStart &&
          row.leave_date <=
            weekEnd,
      ),
    [
      leaves,
      weekStart,
      weekEnd,
    ],
  );

  const totalRecordedHours =
    weekEntries.reduce(
      (sum, row) =>
        sum +
        Number(
          row.total_hrs || 0,
        ),
      0,
    );

  const leaveHours =
    weekLeaves.reduce(
      (sum, row) =>
        sum +
        Number(
          row.hours || 0,
        ),
      0,
    );

  const dailyCapacity =
    Number(user.daily_capacity) || 7;

  const scheduledCapacity =
    5 * dailyCapacity;

  const availableCapacity =
    Math.max(
      0,
      scheduledCapacity -
        leaveHours,
    );

  const utilization =
    availableCapacity > 0
      ? (totalRecordedHours /
          availableCapacity) *
        100
      : totalRecordedHours > 0
        ? null
        : 0;

  const missingOrExtraHours =
    totalRecordedHours -
    availableCapacity;

  const workingDays =
    new Set(
      weekEntries.map(
        (row) =>
          row.work_date,
      ),
    ).size;

  async function remove(id) {
    const confirmed =
      window.confirm(
        "Delete this entry?",
      );

    if (!confirmed) {
      return;
    }

    try {
      await api.delete(
        `/entries/${id}`,
      );

      notify(
        "Entry deleted",
      );

      await reload();
    } catch (error) {
      notify(
        error.response?.data
          ?.detail ||
          "Unable to delete entry.",
      );
    }
  }

  async function exportWeek() {
    setExportError("");
    setExporting(true);
    try {
      await downloadWorkbook(
        "/reports/weekly-utilization/export",
        {
          start_date: weekStart,
          end_date: weekEnd,
          employee_id: user.id,
        },
      );
      notify("Weekly workbook downloaded");
    } catch (error) {
      setExportError(
        await getApiErrorMessage(
          error,
          "Unable to export this week.",
        ),
      );
    } finally {
      setExporting(false);
    }
  }

  function handleWeekChange(
    event,
  ) {
    const selectedDate =
      event.target.value;

    if (!selectedDate) {
      return;
    }

    setWeekStart(
      mondayOf(selectedDate),
    );
  }

  return (
    <>
      <PageHeader
        title="My Timesheet"
        subtitle={
          "Enter working hours using Admin-maintained dropdowns. Leave is recorded separately."
        }
        action={
          <Stack
            direction="row"
            spacing={1}
          >
            <Button
              variant="outlined"
              startIcon={
                <UploadFileRounded />
              }
              onClick={() =>
                setBulkOpen(true)
              }
            >
              Bulk Import
            </Button>

            <Button
              variant="contained"
              startIcon={
                <AddRounded />
              }
              onClick={() =>
                edit({})
              }
            >
              Add time entry
            </Button>
          </Stack>
        }
      />

      {leaveError && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
        >
          {leaveError}
        </Alert>
      )}

      {exportError && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
        >
          {exportError}
        </Alert>
      )}

      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Stack
            direction={{
              xs: "column",
              md: "row",
            }}
            spacing={2}
            sx={{
              alignItems: {
                xs: "stretch",
                md: "center",
              },
              justifyContent: "space-between",
            }}
          >
            <Stack
              direction={{
                xs: "column",
                sm: "row",
              }}
              spacing={2}
              sx={{
                alignItems: {
                  sm: "center",
                },
              }}
            >
              <TextField
                type="date"
                label="Select week"
                value={weekStart}
                slotProps={{
                  inputLabel: {
                    shrink: true,
                  },
                }}
                onChange={
                  handleWeekChange
                }
              />

              <Typography
                color="text.secondary"
              >
                Showing Monday{" "}
                <b>{weekStart}</b>{" "}
                to Friday{" "}
                <b>{weekEnd}</b>
              </Typography>
            </Stack>

            <Stack
              direction="row"
              spacing={1}
            >
              <Button
                variant="outlined"
                onClick={() =>
                  setWeekStart(
                    addDays(
                      weekStart,
                      -7,
                    ),
                  )
                }
              >
                Previous week
              </Button>

              <Button
                variant="outlined"
                onClick={() =>
                  setWeekStart(
                    getCurrentWeekStart(),
                  )
                }
              >
                Current week
              </Button>

              <Button
                variant="outlined"
                onClick={() =>
                  setWeekStart(
                    addDays(
                      weekStart,
                      7,
                    ),
                  )
                }
              >
                Next week
              </Button>

              <Button
                variant="outlined"
                startIcon={
                  exporting ? (
                    <CircularProgress
                      color="inherit"
                      size={18}
                    />
                  ) : (
                    <FileDownloadRounded />
                  )
                }
                disabled={exporting}
                onClick={exportWeek}
              >
                {exporting
                  ? "Exporting..."
                  : "Export week"}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Metrics
        items={[
          [
            "Recorded hours",
            totalRecordedHours.toFixed(
              2,
            ),
          ],
          [
            "Working days",
            workingDays,
          ],
          [
            "Leave hours",
            leaveHours.toFixed(
              2,
            ),
          ],
          [
            "Available capacity",
            availableCapacity.toFixed(
              2,
            ),
          ],
          [
            "Missing / Extra",
            missingOrExtraHours.toFixed(
              2,
            ),
          ],
          [
            "Utilization",
            utilization === null
              ? "N/A"
              : `${utilization.toFixed(
                  2,
                )}%`,
          ],
        ]}
      />

      {weekLeaves.length > 0 && (
        <Alert
          severity="info"
          sx={{ mb: 3 }}
        >
          This week contains{" "}
          <b>
            {leaveHours.toFixed(
              2,
            )}{" "}
            leave hours
          </b>
          . Available capacity has
          been reduced from{" "}
          {scheduledCapacity.toFixed(
            2,
          )}{" "}
          hours to{" "}
          {availableCapacity.toFixed(
            2,
          )}{" "}
          hours.
        </Alert>
      )}

      <Card>
        <CardContent>
          <Typography
            variant="h6"
            fontWeight={800}
            mb={0.5}
          >
            Timesheet entries
          </Typography>

          <Typography
            color="text.secondary"
            mb={2}
          >
            Entries from{" "}
            {weekStart} to{" "}
            {weekEnd}
          </Typography>

          <EntriesTable
            rows={weekEntries}
            actions={(row) => (
              <>
                <IconButton
                  onClick={() =>
                    edit(row)
                  }
                  aria-label="Edit entry"
                >
                  <EditRounded />
                </IconButton>

                <IconButton
                  color="error"
                  onClick={() =>
                    remove(row.id)
                  }
                  aria-label="Delete entry"
                >
                  <DeleteRounded />
                </IconButton>
              </>
            )}
          />
        </CardContent>
      </Card>

      {bulkOpen && (
        <BulkImportDialog
          user={user}
          funds={data.funds}
          tasks={data.tasks}
          clients={data.clients}
          processes={
            data.processes
          }
          allocationGroups={
            data.allocationGroups
          }
          close={() =>
            setBulkOpen(false)
          }
          done={(count) => {
            setBulkOpen(false);

            notify(
              `${count} time entries imported`,
            );

            reload();
          }}
        />
      )}
    </>
  );
}