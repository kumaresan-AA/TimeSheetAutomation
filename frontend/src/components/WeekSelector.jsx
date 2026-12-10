import {
  Button,
  Card,
  CardContent,
  Stack,
  TextField,
  Typography,
} from "@mui/material";

function toLocalDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function mondayOf(value) {
  const date = new Date(`${value}T00:00:00`);
  const day = date.getDay();
  date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  return toLocalDateString(date);
}

export function addDays(value, numberOfDays) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + numberOfDays);
  return toLocalDateString(date);
}

export function getCurrentWeekStart() {
  return mondayOf(toLocalDateString(new Date()));
}

export function WeekSelector({ weekStart, setWeekStart, action }) {
  const weekEnd = addDays(weekStart, 4);

  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Stack
          direction={{ xs: "column", md: "row" }}
          spacing={2}
          sx={{
            alignItems: { xs: "stretch", md: "center" },
            justifyContent: "space-between",
          }}
        >
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={2}
            sx={{ alignItems: { sm: "center" } }}
          >
            <TextField
              type="date"
              label="Select week"
              value={weekStart}
              slotProps={{ inputLabel: { shrink: true } }}
              onChange={(event) => {
                if (event.target.value)
                  setWeekStart(mondayOf(event.target.value));
              }}
            />
            <Typography color="text.secondary">
              Showing Monday <b>{weekStart}</b> to Friday <b>{weekEnd}</b>
            </Typography>
          </Stack>
          <Stack
            direction="row"
            spacing={1}
            sx={{ flexWrap: "wrap", rowGap: 1 }}
          >
            <Button
              variant="outlined"
              onClick={() => setWeekStart((value) => addDays(value, -7))}
            >
              Previous week
            </Button>
            <Button
              variant="outlined"
              onClick={() => setWeekStart(getCurrentWeekStart())}
            >
              Current week
            </Button>
            <Button
              variant="outlined"
              onClick={() => setWeekStart((value) => addDays(value, 7))}
            >
              Next week
            </Button>
            {action}
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
