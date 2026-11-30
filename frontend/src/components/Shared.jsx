import {
  AccessTimeRounded,
  AssessmentRounded,
  CalendarMonthRounded,
  GroupsRounded,
  PaidRounded,
  QueryStatsRounded,
} from "@mui/icons-material";
import {
  Box,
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

export const PageHeader = ({ title, subtitle, action }) => (
  <Box className="page-header">
    <BoxedTitle title={title} subtitle={subtitle} />
    {action && <Box className="page-header-actions">{action}</Box>}
  </Box>
);

function BoxedTitle({ title, subtitle }) {
  return (
    <Box className="page-heading">
      <Typography className="page-eyebrow">TIME & UTILIZATION</Typography>
      <Typography className="page-title" variant="h4">
        {title}
      </Typography>
      <Typography className="page-subtitle" color="text.secondary">
        {subtitle}
      </Typography>
    </Box>
  );
}

export const Metrics = ({ items }) => (
  <Grid container spacing={2} className="metrics-grid">
    {items.map(([label, value]) => (
      <Grid key={label} size={{ xs: 12, sm: 6, md: 3 }}>
        <Card className="metric-card">
          <CardContent className="metric-content">
            <Box className="metric-topline">
              <Typography className="metric-label">{label}</Typography>
              <Box className="metric-icon">{metricIcon(label)}</Box>
            </Box>
            <Typography className="metric-value" variant="h4">
              {value}
            </Typography>
          </CardContent>
        </Card>
      </Grid>
    ))}
  </Grid>
);

function metricIcon(label) {
  const name = label.toLowerCase();
  if (name.includes("utilization") || name.includes("capacity")) {
    return <AssessmentRounded />;
  }
  if (name.includes("day")) return <CalendarMonthRounded />;
  if (name.includes("employee") || name.includes("access")) {
    return <GroupsRounded />;
  }
  if (name.includes("expected") || name.includes("extra")) {
    return <QueryStatsRounded />;
  }
  if (name.includes("recorded") || name.includes("hour")) {
    return <AccessTimeRounded />;
  }
  return <PaidRounded />;
}

export function EntriesTable({ rows, actions }) {
  return (
    <TableContainer className="data-table-container">
      <Table size="small" className="data-table">
        <TableHead>
          <TableRow>
            {[
              "Date",
              "Total Hrs",
              "Type",
              "Fund / Allocation Group",
              "ID",
              "Task",
              "Client Name",
              "Comments",
              "Process Supported",
            ].map((heading) => (
              <TableCell key={heading}>{heading}</TableCell>
            ))}
            {actions && <TableCell>Actions</TableCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={10} align="center">
                <Box className="empty-table-state">
                  <AccessTimeRounded />
                  <Typography>No entries found</Typography>
                  <Typography variant="body2">
                    Time entries will appear here once they are added.
                  </Typography>
                </Box>
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.id} hover>
                <TableCell>{row.work_date}</TableCell>
                <TableCell>
                  <Typography className="table-hours">
                    {Number(row.total_hrs).toFixed(2)}
                    <span> hrs</span>
                  </Typography>
                </TableCell>
                <TableCell>
                  <Chip
                    className="work-type-chip"
                    size="small"
                    label={row.work_type}
                  />
                </TableCell>
                <TableCell sx={{ minWidth: 230 }}>
                  <Typography className="table-primary">
                    {row.fund || "General"}
                  </Typography>
                </TableCell>
                <TableCell>
                  <Typography className="table-secondary">
                    {row.fund_code || "-"}
                  </Typography>
                </TableCell>
                <TableCell>
                  <Typography className="table-primary">{row.task}</Typography>
                </TableCell>
                <TableCell>{row.client_name || "—"}</TableCell>
                <TableCell className="table-comments">
                  {row.comments || "—"}
                </TableCell>
                <TableCell>
                  <Chip
                    className="process-chip"
                    size="small"
                    label={row.process_supported || "—"}
                  />
                </TableCell>
                {actions && <TableCell>{actions(row)}</TableCell>}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function SummaryList({ title, rows }) {
  return (
    <Card className="summary-card">
      <CardContent className="summary-card-content">
        <Box className="summary-card-heading">
          <Box>
            <Typography className="summary-card-eyebrow">BREAKDOWN</Typography>
            <Typography className="summary-card-title">{title}</Typography>
          </Box>
        </Box>
        <Table size="small" className="data-table compact-table">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell align="right">Hours</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={2} align="center">
                  No data available
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.name}>
                  <TableCell>{row.name}</TableCell>
                  <TableCell align="right">{row.hours}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
