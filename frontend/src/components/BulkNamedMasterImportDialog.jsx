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

const IMPORT_CONFIG = {
  tasks: {
    label: "Task",
    headers: ["Task Name", "Process Supported", "Status"],
    nameAliases: ["task_name", "task", "name"],
    sheetName: "Tasks",
    fileName: "task-import-template.xlsx",
  },
  clients: {
    label: "Client",
    headers: ["Client Name", "Status"],
    nameAliases: ["client_name", "client", "name"],
    sheetName: "Clients",
    fileName: "client-import-template.xlsx",
  },
};

function normalizeHeader(value) {
  return String(value || "")
    .replace(/^\ufeff/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function BulkNamedMasterImportDialog({
  kind,
  rows: existingRows,
  processes,
  close,
  done,
}) {
  const config = IMPORT_CONFIG[kind];
  const [parsedRows, setParsedRows] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function downloadTemplate() {
    const worksheet = XLSX.utils.aoa_to_sheet([config.headers]);
    worksheet["!cols"] = config.headers.map((header) => ({
      wch: Math.max(header.length + 4, 18),
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, config.sheetName);
    XLSX.writeFile(workbook, config.fileName);
  }

  function parseRows(rows, headerRowIndex) {
    const headers = rows[headerRowIndex].map(normalizeHeader);
    const get = (record, aliases) => {
      const index = headers.findIndex((header) => aliases.includes(header));
      return index >= 0 ? (record[index] ?? "") : "";
    };
    const existing = new Set(existingRows.map((row) => row.name));
    const seen = new Map();
    return rows
      .slice(headerRowIndex + 1)
      .map((record, index) => {
        const name = String(get(record, config.nameAliases)).trim();
        const processValue =
          kind === "tasks"
            ? String(get(record, ["process_supported", "process"])).trim()
            : "";
        const statusValue = String(get(record, ["status", "active"])).trim();
        if (!name && !processValue && !statusValue) return null;

        const process = processes.find(
          (item) =>
            item.active &&
            item.name.toLowerCase() === processValue.toLowerCase(),
        );
        const normalizedProcess =
          kind !== "tasks"
            ? ""
            : processValue.toUpperCase() === "ALL"
              ? "ALL"
              : process?.name || "";
        const activeValue = statusValue.toLowerCase();
        const active =
          activeValue === "active" || activeValue === "true"
            ? true
            : activeValue === "inactive" || activeValue === "false"
              ? false
              : null;
        let issue = "";
        if (!name) issue = `${config.label} name is required`;
        else if (
          kind === "tasks" &&
          processValue.toUpperCase() !== "ALL" &&
          !process
        )
          issue = "Process not found or inactive";
        else if (active === null) issue = "Status must be Active or Inactive";

        const signature = `${normalizedProcess}\u0000${active}`;
        let status = "Ready";
        if (!issue && existing.has(name)) status = "Already exists";
        else if (!issue && seen.has(name)) {
          if (seen.get(name) === signature) status = "Duplicate in file";
          else issue = "Duplicate name has conflicting values";
        } else if (!issue) seen.set(name, signature);

        return {
          rowNumber: index + headerRowIndex + 2,
          name,
          processSupported: normalizedProcess,
          status: issue ? "Invalid" : status,
          issue:
            issue ||
            (status === "Already exists" || status === "Duplicate in file"
              ? status
              : ""),
          payload:
            !issue && status === "Ready"
              ? kind === "tasks"
                ? {
                    name,
                    process_supported: normalizedProcess,
                    active,
                  }
                : { name, active }
              : null,
        };
      })
      .filter(Boolean);
  }

  async function readFile(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setParsedRows([]);
    setError("");
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: "array",
      });
      let selectedRows = null;
      let headerRowIndex = -1;
      for (const sheetName of workbook.SheetNames) {
        const sheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
          header: 1,
          defval: "",
          raw: false,
        });
        const headerIndex = sheetRows.findIndex((row) => {
          const sheetHeaders = row.map(normalizeHeader);
          return sheetHeaders.some((header) =>
            config.nameAliases.includes(header),
          );
        });
        if (headerIndex >= 0) {
          selectedRows = sheetRows;
          headerRowIndex = headerIndex;
          break;
        }
      }

      if (!selectedRows) {
        setError(`No worksheet has the expected ${config.label} Name column.`);
        return;
      }
      const converted = parseRows(selectedRows, headerRowIndex);
      if (converted.length === 0) {
        setError(`No ${kind} records were found below the column headers.`);
        return;
      }
      setParsedRows(converted);
    } catch {
      setError("Unable to read this Excel file.");
    } finally {
      input.value = "";
    }
  }

  async function importRows() {
    setError("");
    if (parsedRows.some((row) => row.status === "Invalid")) {
      setError("Fix all invalid rows before importing.");
      return;
    }
    const payloads = parsedRows.map((row) => row.payload).filter(Boolean);
    if (!payloads.length) {
      setError(`There are no new ${kind} to import.`);
      return;
    }

    setSaving(true);
    try {
      const response = await api.post(`/admin/${kind}/bulk`, {
        [kind]: payloads,
      });
      done(response.data.created);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(
        typeof detail === "string" ? detail : `Unable to import ${kind}.`,
      );
    } finally {
      setSaving(false);
    }
  }

  const readyCount = parsedRows.filter((row) => row.status === "Ready").length;
  const hasInvalidRows = parsedRows.some((row) => row.status === "Invalid");

  return (
    <Dialog
      open
      fullWidth
      maxWidth="lg"
      slotProps={{ paper: { className: "portal-dialog" } }}
    >
      <DialogTitle>
        Bulk Import {kind === "tasks" ? "Tasks" : "Clients"}
      </DialogTitle>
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
        <Typography variant="body2" sx={{ mb: 2 }}>
          Existing names and identical duplicates in the workbook are skipped.
          Invalid rows must be corrected before any new records are imported.
        </Typography>

        {parsedRows.length > 0 && (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Row</TableCell>
                <TableCell>Name</TableCell>
                {kind === "tasks" && <TableCell>Process</TableCell>}
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {parsedRows.map((row) => (
                <TableRow key={row.rowNumber}>
                  <TableCell>{row.rowNumber}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  {kind === "tasks" && (
                    <TableCell>{row.processSupported}</TableCell>
                  )}
                  <TableCell>
                    <Typography
                      color={
                        row.status === "Invalid"
                          ? "error.main"
                          : row.status === "Ready"
                            ? "success.main"
                            : "text.secondary"
                      }
                      variant="body2"
                    >
                      {row.issue || row.status}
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
          disabled={saving || readyCount === 0 || hasInvalidRows}
          onClick={importRows}
        >
          {saving
            ? "Importing..."
            : `Import ${readyCount} ${kind === "tasks" ? "Tasks" : "Clients"}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
