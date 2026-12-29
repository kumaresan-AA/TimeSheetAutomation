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

const TEMPLATE_HEADERS = [
  "Fund ID",
  "Fund Name",
  "Fund Type",
  "Process Supported",
  "Status",
];
const FUND_TYPES = ["VC", "PE", "RE", "INFRA", "GENERAL"];

function normalizeHeader(value) {
  return String(value || "")
    .replace(/^\ufeff/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function BulkFundImportDialog({ funds, processes, close, done }) {
  const [parsedRows, setParsedRows] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function downloadTemplate() {
    const worksheet = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS]);
    worksheet["!cols"] = TEMPLATE_HEADERS.map((header) => ({
      wch: Math.max(header.length + 4, 18),
    }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Funds");
    XLSX.writeFile(workbook, "fund-import-template.xlsx");
  }

  function parseRows(rows, headerRowIndex) {
    const headers = rows[headerRowIndex].map(normalizeHeader);
    const get = (record, aliases) => {
      const index = headers.findIndex((header) => aliases.includes(header));
      return index >= 0 ? record[index] || "" : "";
    };
    const existing = new Set(
      funds.map((fund) => `${fund.code}\u0000${fund.name}`),
    );
    const seen = new Set();
    return rows
      .slice(headerRowIndex + 1)
      .map((record, index) => {
        const code = String(
          get(record, ["fund_id", "fund_code", "code", "id"]),
        ).trim();
        const name = String(get(record, ["fund_name", "name"])).trim();
        const fundType = String(get(record, ["fund_type", "type"]))
          .trim()
          .toUpperCase();
        const processValue = String(
          get(record, ["process_supported", "process"]),
        ).trim();
        const statusValue = String(get(record, ["status", "active"])).trim();
        const hasData = [code, name, fundType, processValue, statusValue].some(
          (value) => value !== "",
        );
        if (!hasData) return null;

        const process = processes.find(
          (item) =>
            item.active &&
            item.name.toLowerCase() === processValue.toLowerCase(),
        );
        let issue = "";
        if (!code || code === "-") issue = "Fund ID is required";
        else if (!name) issue = "Fund name is required";
        else if (!FUND_TYPES.includes(fundType))
          issue = "Fund type must be VC, PE, RE, INFRA, or GENERAL";
        else if (processValue.toUpperCase() !== "ALL" && !process)
          issue = "Process not found or inactive";
        else if (!["active", "inactive"].includes(statusValue.toLowerCase()))
          issue = "Status must be Active or Inactive";

        const key = `${code}\u0000${name}`;
        let status = "Ready";
        if (!issue && existing.has(key)) status = "Already exists";
        else if (!issue && seen.has(key)) issue = "Duplicate in file";
        else if (!issue) seen.add(key);

        return {
          rowNumber: index + headerRowIndex + 2,
          code,
          name,
          fundType,
          processSupported:
            processValue.toUpperCase() === "ALL" ? "ALL" : process?.name || "",
          active: statusValue.toLowerCase() === "active",
          status: issue ? "Invalid" : status,
          issue: issue || (status === "Already exists" ? status : ""),
          payload:
            !issue && status === "Ready"
              ? {
                  code,
                  name,
                  fund_type: fundType,
                  process_supported:
                    processValue.toUpperCase() === "ALL" ? "ALL" : process.name,
                  active: statusValue.toLowerCase() === "active",
                }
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
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
          header: 1,
          defval: "",
          raw: false,
        });
        const headerIndex = rows.findIndex((row) => {
          const headers = row.map(normalizeHeader);
          return (
            headers.some((header) =>
              ["fund_id", "fund_code", "code", "id"].includes(header),
            ) &&
            headers.some((header) => ["fund_name", "name"].includes(header)) &&
            headers.some((header) => ["fund_type", "type"].includes(header))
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
          "No worksheet has the expected Fund ID, Fund Name, and Fund Type columns.",
        );
        return;
      }
      const converted = parseRows(selectedRows, headerRowIndex);
      if (converted.length === 0) {
        setError("No fund records were found below the column headers.");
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
    const invalidRows = parsedRows.filter((row) => row.status === "Invalid");
    if (invalidRows.length) {
      setError("Fix all invalid rows before importing.");
      return;
    }
    const payloads = parsedRows.map((row) => row.payload).filter(Boolean);
    if (!payloads.length) {
      setError("There are no new funds to import.");
      return;
    }

    setSaving(true);
    try {
      const response = await api.post("/admin/funds/bulk", {
        funds: payloads,
      });
      done(response.data.created);
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Unable to import funds.");
    } finally {
      setSaving(false);
    }
  }

  const hasInvalidRows = parsedRows.some((row) => row.status === "Invalid");
  const readyCount = parsedRows.filter((row) => row.status === "Ready").length;

  return (
    <Dialog
      open
      fullWidth
      maxWidth="lg"
      slotProps={{ paper: { className: "portal-dialog" } }}
    >
      <DialogTitle>Bulk Import Funds</DialogTitle>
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
          Existing ID/name pairs are skipped. Invalid rows must be corrected
          before any new funds are imported.
        </Typography>

        {parsedRows.length > 0 && (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Row</TableCell>
                <TableCell>Fund ID</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Process</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {parsedRows.map((row) => (
                <TableRow key={row.rowNumber}>
                  <TableCell>{row.rowNumber}</TableCell>
                  <TableCell>{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>{row.fundType}</TableCell>
                  <TableCell>{row.processSupported}</TableCell>
                  <TableCell>
                    <Typography
                      color={
                        row.status === "Invalid"
                          ? "error.main"
                          : row.status === "Already exists"
                            ? "text.secondary"
                            : "success.main"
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
          {saving ? "Importing..." : `Import ${readyCount} Funds`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
