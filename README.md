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

The user entry form mirrors Timesheet_Manjula.xlsx: Date, Total Hrs, Type, Fund, ID, Task, Client Name, Comments, and Process Supported. Manager is read-only. Admin maintains Funds and Tasks and can delete only unused master records.

Users can bulk import `.xlsx` or `.xls` workbooks from My Timesheet. The importer finds the worksheet with the timesheet headers, skips blank and daily-total rows, previews entries, and validates them against active master data before importing. The Download Template button provides a workbook with the same columns.
