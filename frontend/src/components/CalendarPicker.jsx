import { useEffect, useId, useRef, useState } from "react";
import {
  CalendarMonthRounded,
  ChevronLeftRounded,
  ChevronRightRounded,
} from "@mui/icons-material";
import {
  Box,
  Button,
  ClickAwayListener,
  IconButton,
  InputAdornment,
  Paper,
  Popover,
  TextField,
  Typography,
} from "@mui/material";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function formatLocalDate(date) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText) - 1;
  const day = Number(dayText);
  const date = new Date(year, month, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function firstOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function calendarDates(month) {
  const firstDay = firstOfMonth(month);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  return Array.from(
    { length: 42 },
    (_, index) =>
      new Date(
        firstDay.getFullYear(),
        firstDay.getMonth(),
        1 - mondayOffset + index,
      ),
  );
}

function accessibleDate(date) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

export function CalendarPicker({ value, onChange }) {
  const pickerId = useId();
  const inputRef = useRef(null);
  const dateButtonRefs = useRef(new Map());
  const selectedDate = parseLocalDate(value);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [anchorEl, setAnchorEl] = useState(null);
  const [visibleMonth, setVisibleMonth] = useState(() =>
    firstOfMonth(selectedDate || today),
  );
  const [focusedDate, setFocusedDate] = useState(selectedDate || today);
  const open = Boolean(anchorEl);
  const dates = calendarDates(visibleMonth);
  const monthLabel = new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
  }).format(visibleMonth);

  useEffect(() => {
    if (selectedDate) {
      setVisibleMonth(firstOfMonth(selectedDate));
      setFocusedDate(selectedDate);
    }
  }, [value]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(focusFocusedDate);
    }
  }, [focusedDate, open, visibleMonth]);

  function focusFocusedDate() {
    dateButtonRefs.current.get(formatLocalDate(focusedDate))?.focus();
  }

  function openCalendar() {
    const initialDate = selectedDate || today;
    setVisibleMonth(firstOfMonth(initialDate));
    setFocusedDate(initialDate);
    setAnchorEl(inputRef.current);
  }

  function closeCalendar() {
    setAnchorEl(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function selectDate(date) {
    onChange(formatLocalDate(date));
    closeCalendar();
  }

  function changeMonth(offset) {
    const nextMonth = new Date(
      visibleMonth.getFullYear(),
      visibleMonth.getMonth() + offset,
      1,
    );
    const targetDay = Math.min(
      focusedDate.getDate(),
      new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate(),
    );
    setVisibleMonth(nextMonth);
    setFocusedDate(
      new Date(nextMonth.getFullYear(), nextMonth.getMonth(), targetDay),
    );
  }

  function handleGridKeyDown(event) {
    let nextDate;
    const dayOffset = (focusedDate.getDay() + 6) % 7;

    switch (event.key) {
      case "ArrowLeft":
        nextDate = new Date(
          focusedDate.getFullYear(),
          focusedDate.getMonth(),
          focusedDate.getDate() - 1,
        );
        break;
      case "ArrowRight":
        nextDate = new Date(
          focusedDate.getFullYear(),
          focusedDate.getMonth(),
          focusedDate.getDate() + 1,
        );
        break;
      case "ArrowUp":
        nextDate = new Date(
          focusedDate.getFullYear(),
          focusedDate.getMonth(),
          focusedDate.getDate() - 7,
        );
        break;
      case "ArrowDown":
        nextDate = new Date(
          focusedDate.getFullYear(),
          focusedDate.getMonth(),
          focusedDate.getDate() + 7,
        );
        break;
      case "Home":
        nextDate = new Date(
          focusedDate.getFullYear(),
          focusedDate.getMonth(),
          focusedDate.getDate() - dayOffset,
        );
        break;
      case "End":
        nextDate = new Date(
          focusedDate.getFullYear(),
          focusedDate.getMonth(),
          focusedDate.getDate() + (6 - dayOffset),
        );
        break;
      case "PageUp":
      case "PageDown": {
        const monthOffset = event.key === "PageUp" ? -1 : 1;
        const yearOffset = event.shiftKey ? monthOffset * 12 : monthOffset;
        const year = focusedDate.getFullYear();
        const month = focusedDate.getMonth() + yearOffset;
        const lastDay = new Date(year, month + 1, 0).getDate();
        nextDate = new Date(
          year,
          month,
          Math.min(focusedDate.getDate(), lastDay),
        );
        break;
      }
      default:
        return;
    }

    event.preventDefault();
    setFocusedDate(nextDate);
    setVisibleMonth(firstOfMonth(nextDate));
  }

  function handleFieldKeyDown(event) {
    if (
      event.key === "Enter" ||
      event.key === " " ||
      event.key === "ArrowDown"
    ) {
      event.preventDefault();
      openCalendar();
    }
  }

  const displayValue = selectedDate
    ? new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(selectedDate)
    : value;

  return (
    <>
      <TextField
        fullWidth
        label="Date"
        value={displayValue}
        inputRef={inputRef}
        onClick={openCalendar}
        className="calendar-picker-field"
        slotProps={{
          input: {
            readOnly: true,
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  aria-label="Open calendar"
                  aria-haspopup="dialog"
                  aria-expanded={open}
                  onClick={openCalendar}
                  edge="end"
                  size="small"
                >
                  <CalendarMonthRounded />
                </IconButton>
              </InputAdornment>
            ),
          },
          htmlInput: {
            "aria-haspopup": "dialog",
            "aria-expanded": open,
            "aria-controls": open ? `calendar-${pickerId}` : undefined,
            onKeyDown: handleFieldKeyDown,
          },
        }}
      />
      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={closeCalendar}
        disableAutoFocus
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        marginThreshold={8}
        slotProps={{
          paper: { className: "calendar-picker-popover-shell" },
          transition: { onEntered: focusFocusedDate },
        }}
      >
        <ClickAwayListener onClickAway={closeCalendar}>
          <Paper
            id={`calendar-${pickerId}`}
            role="dialog"
            aria-labelledby={`calendar-heading-${pickerId}`}
            elevation={0}
            className="calendar-picker-paper"
          >
            <Box className="calendar-picker-header">
              <Button
                className="calendar-picker-today"
                onClick={() => selectDate(today)}
                size="small"
              >
                Today
              </Button>
              <IconButton
                aria-label="Previous month"
                onClick={() => changeMonth(-1)}
                size="small"
              >
                <ChevronLeftRounded />
              </IconButton>
              <Typography
                id={`calendar-heading-${pickerId}`}
                className="calendar-picker-month"
                aria-live="polite"
              >
                {monthLabel}
              </Typography>
              <IconButton
                aria-label="Next month"
                onClick={() => changeMonth(1)}
                size="small"
              >
                <ChevronRightRounded />
              </IconButton>
            </Box>
            <Box
              className="calendar-picker-grid"
              role="grid"
              aria-label={monthLabel}
              onKeyDown={handleGridKeyDown}
            >
              <Box className="calendar-picker-week-row" role="row">
                {WEEKDAYS.map((day) => (
                  <Typography
                    key={day}
                    className="calendar-picker-weekday"
                    role="columnheader"
                  >
                    {day}
                  </Typography>
                ))}
              </Box>
              {Array.from({ length: 6 }, (_, weekIndex) => (
                <Box
                  key={weekIndex}
                  className="calendar-picker-week-row"
                  role="row"
                >
                  {dates.slice(weekIndex * 7, weekIndex * 7 + 7).map((date) => {
                    const dateKey = formatLocalDate(date);
                    const isSelected =
                      selectedDate && formatLocalDate(selectedDate) === dateKey;
                    const isToday = formatLocalDate(today) === dateKey;
                    const isOutsideMonth =
                      date.getMonth() !== visibleMonth.getMonth();
                    const dayClasses = [
                      "calendar-picker-day",
                      isOutsideMonth && "calendar-picker-day--outside",
                      isSelected && "calendar-picker-day--selected",
                      isToday && "calendar-picker-day--today",
                    ]
                      .filter(Boolean)
                      .join(" ");

                    return (
                      <button
                        key={dateKey}
                        ref={(element) => {
                          if (element) {
                            dateButtonRefs.current.set(dateKey, element);
                          } else {
                            dateButtonRefs.current.delete(dateKey);
                          }
                        }}
                        type="button"
                        role="gridcell"
                        className={dayClasses}
                        aria-label={accessibleDate(date)}
                        aria-selected={Boolean(isSelected)}
                        aria-current={isToday ? "date" : undefined}
                        tabIndex={
                          formatLocalDate(focusedDate) === dateKey ? 0 : -1
                        }
                        onFocus={() => setFocusedDate(date)}
                        onClick={() => selectDate(date)}
                      >
                        {date.getDate()}
                      </button>
                    );
                  })}
                </Box>
              ))}
            </Box>
          </Paper>
        </ClickAwayListener>
      </Popover>
    </>
  );
}
