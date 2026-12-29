import { useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import * as XLSX from "xlsx";
import { api } from "../api";
import { inferImportMode, matchImportFund } from "../masterData.mjs";

const TEMPLATE_HEADERS = [
  "Date",
  "Total Hrs",
  "Type",
  "Fund",
  "ID",
  "Task",
  "Client Name",
  "Comments (if any)",
  "Process Supported",
];

function normalizeHeader(value) {
  return String(value || "")
    .replace(/^\ufeff/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function BulkImportDialog({
  user,
  funds,
  tasks,
  clients,
  processes,
  allocationGroups,
  close,
  done,
}) {
  const [parsedRows, setParsedRows] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function findByName(items, name) {
    const needle = String(name || "")
      .trim()
      .toLowerCase();
    return items.find(
      (item) =>
        item.active &&
        [item.name, item.code].some(
          (value) =>
            String(value || "")
              .trim()
              .toLowerCase() === needle,
        ),
    );
  }

  function normalizeDate(value) {
    if (value instanceof Date) {
      const year = value.getFullYear();
      const month = String(value.getMonth() + 1).padStart(2, "0");
      const day = String(value.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    }
    const text = String(value || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

    const formattedDate = text.match(
      /^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/,
    );
    if (formattedDate) {
      const [, month, day, inputYear] = formattedDate;
      const year =
        inputYear.length === 2
          ? Number(inputYear) < 50
            ? `20${inputYear}`
            : `19${inputYear}`
          : inputYear;
      const parsed = new Date(
        Date.UTC(Number(year), Number(month) - 1, Number(day)),
      );
      if (
        parsed.getUTCFullYear() !== Number(year) ||
        parsed.getUTCMonth() !== Number(month) - 1 ||
        parsed.getUTCDate() !== Number(day)
      ) {
        return text;
      }
      return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    }
    return text;
  }

  function convertRows(rows, headerRowIndex) {
    setError("");
    if (headerRowIndex < 0 || rows.length <= headerRowIndex + 1) {
      setParsedRows([]);
      setError(
        "No timesheet entries found. Expected columns like Date, Total Hrs, Fund, ID, and Task.",
      );
      return;
    }

    const headers = rows[headerRowIndex].map((value) => normalizeHeader(value));
    const get = (record, aliases) => {
      const index = headers.findIndex((header) => aliases.includes(header));
      return index >= 0 ? record[index] || "" : "";
    };

    const converted = rows
      .slice(headerRowIndex + 1)
      .map((record, index) => {
        const dateValue = normalizeDate(get(record, ["date", "work_date"]));
        const hoursValue = get(record, ["hours", "total_hrs"]);
        const allocationType = get(record, [
          "allocation_type",
          "allocation_mode",
        ]);
        const fundCodeValue = get(record, ["fund_code", "fund_id", "id"]);
        const fundNameValue = get(record, ["fund", "fund_name"]);
        const groupValue = get(record, [
          "allocation_group",
          "allocation_group_name",
        ]);
        const taskValue = get(record, ["task", "task_name", "task_id"]);
        const clientValue = get(record, ["client", "client_name", "client_id"]);
        const processValue = get(record, ["process_supported", "process"]);
        const comments = get(record, [
          "comments",
          "comment",
          "comments_if_any",
        ]);
        const workTypeValue = get(record, ["work_type", "type"]);

        const { fund, ambiguous: ambiguousFund } = matchImportFund(
          funds,
          fundCodeValue,
          fundNameValue,
        );
        const group =
          findByName(allocationGroups, groupValue) ||
          findByName(allocationGroups, fundNameValue);
        const modeText = allocationType
          .trim()
          .toUpperCase()
          .replace(/[\s-]+/g, "_");
        const hasFundReference = [fundCodeValue, fundNameValue].some(
          (value) => String(value || "").trim() !== "",
        );
        const mode = inferImportMode({
          explicitMode: modeText,
          fund,
          ambiguousFund,
          group,
          hasFundReference,
        });
        const task = findByName(tasks, taskValue);
        const client = clientValue ? findByName(clients, clientValue) : null;
        const process = processValue
          ? findByName(processes, processValue)?.name || processValue
          : user.process;

        const hasData = [
          dateValue,
          hoursValue,
          fundCodeValue,
          fundNameValue,
          groupValue,
          taskValue,
        ].some((value) => String(value || "").trim() !== "");
        if (!hasData || !dateValue || dateValue.toLowerCase() === "total") {
          return null;
        }

        let issue = "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) issue = "Invalid date";
        else if (ambiguousFund && mode !== "ALLOCATION_GROUP") {
          issue = "Fund is ambiguous; provide its Fund ID and name";
        } else if (
          !Number.isFinite(Number(hoursValue)) ||
          Number(hoursValue) <= 0 ||
          Number(hoursValue) > 24
        )
          issue = "Hours must be greater than 0 and up to 24";
        else if (!mode)
          issue = "Fund or Allocation Group not found or inactive";
        else if (
          !["FUND", "SPECIFIC_FUND", "ALLOCATION_GROUP"].includes(mode)
        ) {
          issue = "Allocation Type must be FUND or ALLOCATION_GROUP";
        } else if ((mode === "FUND" || mode === "SPECIFIC_FUND") && !fund) {
          issue = "Fund not found or inactive";
        } else if (mode === "ALLOCATION_GROUP") {
          if (!group) issue = "Allocation group not found or inactive";
        }
        if (!issue && !task) issue = "Task not found or inactive";
        if (!issue && clientValue && !client)
          issue = "Client not found or inactive";

        return {
          rowNumber: index + headerRowIndex + 2,
          dateValue,
          hoursValue,
          allocationName: fund?.name || group?.name || fundNameValue || "",
          taskName: task?.name || taskValue,
          issue,
          payload: !issue
            ? {
                user_id: user.id,
                work_date: dateValue,
                total_hrs: Number(hoursValue),
                work_type: workTypeValue || fund?.fund_type || "GENERAL",
                fund_id:
                  mode === "FUND" || mode === "SPECIFIC_FUND" ? fund.id : null,
                allocation_group_id:
                  mode === "ALLOCATION_GROUP" ? group.id : null,
                task_id: task.id,
                client_id: client?.id || null,
                comments,
                process_supported:
                  fund?.process_supported === "ALL"
                    ? process
                    : group?.process_supported === "ALL"
                      ? process
                      : fund?.process_supported ||
                        group?.process_supported ||
                        process,
              }
            : null,
        };
      })
      .filter(Boolean);

    if (converted.length === 0) {
      setParsedRows([]);
      setError(
        "No dated time-entry rows were found in the selected worksheet.",
      );
      return;
    }

    setParsedRows(converted);
  }

  function downloadTemplate() {
    const worksheet = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS]);
    worksheet["!cols"] = TEMPLATE_HEADERS.map((header) => ({
      wch: Math.max(header.length + 4, 14),
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Timesheet");
    XLSX.writeFile(workbook, "timesheet-import-template.xlsx");
  }

  async function readFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setParsedRows([]);
    setError("");
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
      let selectedRows = null;
      let headerRowIndex = -1;

      for (const sheetName of workbook.SheetNames) {
        const worksheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(worksheet, {
          header: 1,
          defval: "",
          raw: false,
        });
        const headerIndex = rows.findIndex((row) => {
          const headers = row.map(normalizeHeader);
          return (
            headers.includes("date") &&
            (headers.includes("total_hrs") || headers.includes("hours")) &&
            headers.includes("task")
          );
        });
        if (headerIndex >= 0) {
          selectedRows = rows;
          headerRowIndex = headerIndex;
          break;
        }
      }

      if (!selectedRows) {
        setError(
          "No worksheet has the expected timesheet columns (Date, Total Hrs, Task).",
        );
        return;
      }
      convertRows(selectedRows, headerRowIndex);
    } catch {
      setParsedRows([]);
      setError("Unable to read this Excel file.");
    } finally {
      event.target.value = "";
    }
  }

  async function importRows() {
    setError("");
    const payloads = parsedRows.map((row) => row.payload).filter(Boolean);
    if (!payloads.length) {
      setError("No valid rows to import.");
      return;
    }
    if (payloads.length !== parsedRows.length) {
      setError("Fix all validation errors before importing.");
      return;
    }
    setSaving(true);
    try {
      await api.post("/entries/bulk", { entries: payloads });
      done(payloads.length);
    } catch (err) {
      setError(err.response?.data?.detail || "Unable to import time entries.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="lg"
      slotProps={{ paper: { className: "portal-dialog" } }}
    >
      <DialogTitle>Bulk Import Time Entries</DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <Stack direction="row" spacing={1} sx={{ mb: 2, alignItems: "center" }}>
          <Button component="label" variant="outlined">
            Choose Excel
            <input
              hidden
              accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              type="file"
              onChange={readFile}
            />
          </Button>
          <Button onClick={downloadTemplate}>Download Template</Button>
        </Stack>

        {parsedRows.length > 0 && (
          <Table size="small" sx={{ mt: 2 }}>
            <TableHead>
              <TableRow>
                <TableCell>Row</TableCell>
                <TableCell>Date</TableCell>
                <TableCell>Hours</TableCell>
                <TableCell>Fund / Group</TableCell>
                <TableCell>Task</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {parsedRows.map((row) => (
                <TableRow key={row.rowNumber}>
                  <TableCell>{row.rowNumber}</TableCell>
                  <TableCell>{row.dateValue}</TableCell>
                  <TableCell>{row.hoursValue}</TableCell>
                  <TableCell>{row.allocationName}</TableCell>
                  <TableCell>{row.taskName}</TableCell>
                  <TableCell>
                    <Typography
                      color={row.issue ? "error.main" : "success.main"}
                      variant="body2"
                    >
                      {row.issue || "Ready"}
                    </Typography>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>Cancel</Button>
        <Button
          variant="contained"
          disabled={saving || parsedRows.length === 0}
          onClick={importRows}
          sx={{ "&.Mui-disabled": { color: "#fff" } }}
        >
          {saving ? "Importing..." : `Import ${parsedRows.length} Entries`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
