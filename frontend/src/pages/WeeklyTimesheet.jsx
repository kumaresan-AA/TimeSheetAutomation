import { useState } from "react";
import { VisibilityRounded } from "@mui/icons-material";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { EntriesTable, PageHeader, SummaryList } from "../components/Shared";

export function WeeklyTimesheet({ rows }) {
  const [selectedId, setSelectedId] = useState("");
  const selected = rows.find((row) => String(row.employee_id) === selectedId);
  return (
    <>
      <PageHeader
        title="Weekly Timesheet"
        subtitle="Equivalent of the consolidated weekly timesheet workbook."
      />
      <Card>
        <CardContent>
          <Box className="table-toolbar">
            <Box>
              <Typography className="summary-card-eyebrow">
                TEAM OVERVIEW
              </Typography>
              <Typography className="summary-card-title">
                Weekly employee totals
              </Typography>
            </Box>
            <Chip
              className="process-chip"
              size="small"
              label={`${rows.length} employees`}
            />
          </Box>
          <TableContainer className="page-table-container">
            <Table className="data-table weekly-table">
              <TableHead>
                <TableRow>
                  {[
                    "Employee",
                    "Process",
                    "Expected",
                    "Recorded",
                    "Extra / Missing",
                    "Utilization",
                    "Details",
                  ].map((heading) => (
                    <TableCell key={heading}>{heading}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.employee_id}>
                    <TableCell>
                      <b>{row.employee}</b>
                    </TableCell>
                    <TableCell>{row.process}</TableCell>
                    <TableCell>{row.expected_hours}</TableCell>
                    <TableCell>{row.recorded_hours}</TableCell>
                    <TableCell>{row.extra_missing_hours}</TableCell>
                    <TableCell>
                      <Chip
                        label={
                          row.utilization === null
                            ? "N/A"
                            : `${Number(row.utilization).toFixed(2)}%`
                        }
                        color={
                          row.utilization === null
                            ? "default"
                            : row.utilization > 100
                            ? "warning"
                            : row.utilization >= 80
                              ? "success"
                              : "default"
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <Button
                        startIcon={<VisibilityRounded />}
                        onClick={() => setSelectedId(String(row.employee_id))}
                      >
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
      {selected && (
        <Grid container spacing={3} sx={{ mt: 0 }}>
          <Grid size={{ xs: 12, md: 4 }}>
            <SummaryList
              title="Task Level View"
              rows={selected.task_level || []}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <SummaryList
              title="Fund Level View"
              rows={selected.fund_level || []}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <SummaryList
              title="Allocation Group View"
              rows={selected.allocation_level || []}
            />
          </Grid>
          <Grid size={{ xs: 12 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" fontWeight={900} mb={2}>
                  Detailed Timesheet
                </Typography>
                <EntriesTable rows={selected.details || []} />
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      )}
    </>
  );
}
