import { useState } from "react";
import {
  AddRounded,
  DeleteRounded,
  EditRounded,
  SearchRounded,
} from "@mui/icons-material";
import {
  Alert,
  Button,
  Box,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableContainer,
  TableRow,
  TextField,
  Typography,
  Card,
  CardContent,
} from "@mui/material";
import { api } from "../api";
import { Metrics, PageHeader } from "../components/Shared";
import { newestFirst } from "../masterData.mjs";
import { BulkFundImportDialog } from "../components/BulkFundImportDialog";
import { BulkNamedMasterImportDialog } from "../components/BulkNamedMasterImportDialog";

export function MasterPage({ kind, rows, processes, reload, notify }) {
  const [dialog, setDialog] = useState(null);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [namedImportOpen, setNamedImportOpen] = useState(false);
  const [search, setSearch] = useState("");
  const title = {
    funds: "Fund Master",
    tasks: "Task Master",
    clients: "Client Master",
    processes: "Process Master",
    "allocation-groups": "Allocation Group Master",
  }[kind];
  const activeCount = rows.filter((row) => row.active).length;
  const filteredRows = newestFirst(rows).filter((row) => {
    const query = search.trim().toLowerCase();
    return (
      !query ||
      [row.name, row.code, row.process_supported, row.fund_type]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    );
  });
  const columnCount =
    kind === "funds"
      ? 6
      : ["tasks", "allocation-groups"].includes(kind)
        ? 4
        : 3;

  async function remove(row) {
    if (!window.confirm(`Delete ${row.name}?`)) return;
    try {
      await api.delete(`/admin/${kind}/${row.id}`);
      notify("Record deleted");
      reload();
    } catch (err) {
      window.alert(err.response?.data?.detail || "Delete failed");
    }
  }

  return (
    <>
      <PageHeader
        title={title}
        subtitle="Admin-maintained values appear immediately in user dropdowns."
        action={
          <Stack direction="row" spacing={1}>
            {kind === "funds" && (
              <Button
                variant="outlined"
                onClick={() => setBulkImportOpen(true)}
              >
                Import funds
              </Button>
            )}
            {["tasks", "clients"].includes(kind) && (
              <Button
                variant="outlined"
                onClick={() => setNamedImportOpen(true)}
              >
                Import {kind}
              </Button>
            )}
            <Button
              variant="contained"
              startIcon={<AddRounded />}
              onClick={() => setDialog({})}
            >
              Add record
            </Button>
          </Stack>
        }
      />
      <Metrics
        items={[
          ["Total records", rows.length],
          ["Active records", activeCount],
          ["Inactive records", rows.length - activeCount],
        ]}
      />
      <Card>
        <CardContent>
          <Box className="table-toolbar">
            <Box>
              <Typography className="summary-card-eyebrow">
                MASTER DATA
              </Typography>
              <Typography className="summary-card-title">
                {search
                  ? `${filteredRows.length} matching records`
                  : "Directory"}
              </Typography>
            </Box>
            <TextField
              size="small"
              placeholder={`Search ${kind.replace("-", " ")}...`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchRounded fontSize="small" />
                    </InputAdornment>
                  ),
                },
              }}
            />
          </Box>
          <TableContainer className="page-table-container">
            <Table className="data-table master-data-table">
              <TableHead>
                <TableRow>
                  {kind === "funds" && (
                    <>
                      <TableCell>Fund ID</TableCell>
                      <TableCell>Type</TableCell>
                      <TableCell>Process</TableCell>
                    </>
                  )}
                  <TableCell>Name</TableCell>
                  {["tasks", "allocation-groups"].includes(kind) && (
                    <TableCell>Process</TableCell>
                  )}
                  <TableCell>Status</TableCell>
                  <TableCell>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={columnCount} align="center">
                      No matching records.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRows.map((row) => (
                    <TableRow key={row.id}>
                      {kind === "funds" && (
                        <>
                          <TableCell>{row.code}</TableCell>
                          <TableCell>{row.fund_type}</TableCell>
                          <TableCell>{row.process_supported}</TableCell>
                        </>
                      )}
                      <TableCell>{row.name}</TableCell>
                      {["tasks", "allocation-groups"].includes(kind) && (
                        <TableCell>{row.process_supported}</TableCell>
                      )}
                      <TableCell>
                        <Chip
                          label={row.active ? "Active" : "Inactive"}
                          color={row.active ? "success" : "default"}
                          size="small"
                        />
                      </TableCell>
                      <TableCell>
                        <IconButton onClick={() => setDialog(row)}>
                          <EditRounded />
                        </IconButton>
                        <IconButton color="error" onClick={() => remove(row)}>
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
      {dialog !== null && (
        <MasterDialog
          kind={kind}
          current={dialog.id ? dialog : null}
          processes={processes}
          close={() => setDialog(null)}
          done={() => {
            if (!dialog.id) setSearch("");
            setDialog(null);
            notify("Record saved");
            reload();
          }}
        />
      )}
      {kind === "funds" && bulkImportOpen && (
        <BulkFundImportDialog
          funds={rows}
          processes={processes}
          close={() => setBulkImportOpen(false)}
          done={(count) => {
            setBulkImportOpen(false);
            notify(`${count} funds imported`);
            reload();
          }}
        />
      )}
      {["tasks", "clients"].includes(kind) && namedImportOpen && (
        <BulkNamedMasterImportDialog
          kind={kind}
          rows={rows}
          processes={processes}
          close={() => setNamedImportOpen(false)}
          done={(count) => {
            setNamedImportOpen(false);
            notify(`${count} ${kind} imported`);
            reload();
          }}
        />
      )}
    </>
  );
}

function MasterDialog({ kind, current, processes, close, done }) {
  const [form, setForm] = useState({
    name: current?.name || "",
    code: current?.code || "",
    fund_type: current?.fund_type || "GENERAL",
    process_supported: current?.process_supported || "ALL",
    active: current?.active ?? true,
  });
  const [error, setError] = useState("");

  async function save() {
    setError("");
    const payload =
      kind === "funds"
        ? {
            code: form.code,
            name: form.name,
            fund_type: form.fund_type,
            process_supported: form.process_supported,
            active: form.active,
          }
        : ["tasks", "allocation-groups"].includes(kind)
          ? {
              name: form.name,
              process_supported: form.process_supported,
              active: form.active,
            }
          : { name: form.name, active: form.active };
    try {
      current
        ? await api.put(`/admin/${kind}/${current.id}`, payload)
        : await api.post(`/admin/${kind}`, payload);
      done();
    } catch (err) {
      setError(err.response?.data?.detail || "Unable to save record.");
    }
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      slotProps={{ paper: { className: "portal-dialog" } }}
    >
      <DialogTitle>{current ? "Edit" : "Add"} record</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          {error && <Alert severity="error">{error}</Alert>}
          {kind === "funds" && (
            <>
              <TextField
                label="Fund ID"
                value={form.code}
                onChange={(event) =>
                  setForm({ ...form, code: event.target.value })
                }
              />
              <TextField
                select
                label="Fund Type"
                value={form.fund_type}
                onChange={(event) =>
                  setForm({ ...form, fund_type: event.target.value })
                }
              >
                {["VC", "PE", "RE", "INFRA", "GENERAL"].map((item) => (
                  <MenuItem key={item} value={item}>
                    {item}
                  </MenuItem>
                ))}
              </TextField>
            </>
          )}
          <TextField
            label="Name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          {["funds", "tasks", "allocation-groups"].includes(kind) && (
            <TextField
              select
              label="Process Supported"
              value={form.process_supported}
              onChange={(event) =>
                setForm({ ...form, process_supported: event.target.value })
              }
            >
              <MenuItem value="ALL">ALL</MenuItem>
              {processes.map((item) => (
                <MenuItem key={item.id} value={item.name}>
                  {item.name}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            select
            label="Status"
            value={form.active ? "true" : "false"}
            onChange={(event) =>
              setForm({ ...form, active: event.target.value === "true" })
            }
          >
            <MenuItem value="true">Active</MenuItem>
            <MenuItem value="false">Inactive</MenuItem>
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>Cancel</Button>
        <Button variant="contained" onClick={save}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
