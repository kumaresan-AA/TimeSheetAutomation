# Time & Utilization Tracker POC v2

## Demo logins
- User: `manjula` / `demo123`
- Manager: `manager` / `demo123`
- Admin: `admin` / `demo123`

## Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## Frontend
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. API docs: http://localhost:8000/docs.

The user entry form mirrors Timesheet_Manjula.xlsx: Date, Total Hrs, Type, Fund or Allocation Group, Task, Client Name, Comments, and Process Supported. Manager is read-only. Admin maintains real Funds, Tasks, Clients, Processes, Allocation Groups, and Users. Referenced master records can be deactivated but not deleted.

Users can bulk import `.xlsx` or `.xls` workbooks from My Timesheet. The importer finds the worksheet with the timesheet headers, skips blank and daily-total rows, previews entries, and validates them against active master data before importing. The Download Template button provides a workbook with the same columns.

Users can record full-day or half-day leave by date from My Leave; managers and admins can record it for any active user. Weekly Utilization supports inclusive start/end dates plus employee and process filters. Export downloads the formatted multi-sheet Excel workbook for those filters; employees can also export their selected week from My Timesheet. Available capacity uses each employee's configured daily capacity (up to seven hours) less recorded leave hours.

Admins can add and edit users from Admin > Users, assign a username, initial password, role, active process, and daily capacity, and deactivate users. A user with timesheet or leave history cannot be deleted. Startup applies additive SQLite schema migrations in place; it does not reset the database.
