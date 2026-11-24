import {
  Card,
  CardContent,
  Chip,
  Grid,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";

export const PageHeader = ({ title, subtitle, action }) => (
  <Stack
    direction="row"
    sx={{ justifyContent: "space-between", alignItems: "center", mb: 3 }}
  >
    <BoxedTitle title={title} subtitle={subtitle} />
    {action}
  </Stack>
);

function BoxedTitle({ title, subtitle }) {
  return (
    <div>
      <Typography variant="h4" fontWeight={900}>
        {title}
      </Typography>
      <Typography color="text.secondary">{subtitle}</Typography>
    </div>
  );
}

export const Metrics = ({ items }) => (
  <Grid container spacing={2} sx={{ mb: 3 }}>
    {items.map(([label, value]) => (
      <Grid key={label} size={{ xs: 12, sm: 6, md: 3 }}>
        <Card className="metric">
          <CardContent>
            <Typography color="text.secondary">{label}</Typography>
            <Typography variant="h4" fontWeight={900}>
              {value}
            </Typography>
          </CardContent>
        </Card>
      </Grid>
    ))}
  </Grid>
);

export function EntriesTable({ rows, actions }) {
  return (
    <TableContainer>
      <Table size="small">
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
                No entries found.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.id} hover>
                <TableCell>{row.work_date}</TableCell>
                <TableCell>
                  <b>{Number(row.total_hrs).toFixed(2)}</b>
                </TableCell>
                <TableCell>
                  <Chip size="small" label={row.work_type} />
                </TableCell>
                <TableCell sx={{ minWidth: 230 }}>
                  {row.fund || "General"}
                </TableCell>
                <TableCell>{row.fund_code || "-"}</TableCell>
                <TableCell>{row.task}</TableCell>
                <TableCell>{row.client_name}</TableCell>
                <TableCell>{row.comments}</TableCell>
                <TableCell>{row.process_supported}</TableCell>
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
    <Card>
      <CardContent>
        <Typography variant="h6" fontWeight={900} mb={2}>
          {title}
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Name</TableCell>
              <TableCell align="right">Hours</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={2}>No data</TableCell>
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
