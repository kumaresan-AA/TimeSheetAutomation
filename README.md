# Time & Utilization Tracker POC v2

## Demo logins
- User: `manjula` / `demo123`
- Manager: `manager` / `demo123`
- Admin: `admin` / `demo123`

## Authentication and authorization
Successful login returns a 12-hour signed Bearer token. The frontend keeps the
token and current user in the browser's session storage; expired or invalid
tokens return the user to the login screen. Calendar, timesheet, leave, report,
user-management, and master-write access is checked against the authenticated
database user. A manager can access only active USER accounts assigned to that
manager.

For a persistent or multi-worker deployment, configure
`TIMESHEET_AUTH_SECRET` to the same strong random secret for every backend
worker. If unset, the backend generates a process-local secret, so restarting
the backend invalidates existing tokens. For example, in PowerShell, set the
environment variable before starting Uvicorn:

```powershell
$env:TIMESHEET_AUTH_SECRET = (python -c "import secrets; print(secrets.token_urlsafe(48))")
```

Passwords remain stored in the existing plaintext demo format to preserve the
current demo logins. Replacing this with salted password hashing is a security
follow-up required before production use.

## Local database backup and restore

Admins can use **Database Backup** in the sidebar to download a `.sqlite`
database file or import a previously downloaded backup. Earlier `.sql` backups
from this application remain importable. The file contains the SQLite
structure and records, including plaintext passwords. It is not encrypted:
restrict access and keep a separate copy on secure off-server storage.
Downloads and imports are limited to 128 MB.
These operations require Python 3.11 or newer with SQLite serialization
support enabled.

Import accepts SQLite database files and this application's previous `.sql`
backup format when the database structures are compatible: tables, columns,
foreign keys, and uniqueness rules must match. Column order, defaults, and
generated index names may differ. It validates the database and, for old `.sql`
backups, their embedded SQL dump without executing uploaded SQL. Validation
does not authenticate a backup's origin, so import only trusted files. Before
replacing data, it saves a timestamped `.sqlite`
safety backup in
`backend\backups`; restrict that directory with operating-system permissions.
All existing sessions are invalidated, so users must sign in again. Safety
backups are not automatically deleted.

Run the backend as a **single worker** when using online restore, and stop any
other processes that access the SQLite database. Requests to this worker wait
while a restore completes; other workers or external database clients cannot be
paused by the application. Do not use Uvicorn reload or multiple workers for
an online restore.

If the Admin Panel is unavailable, stop the backend and all other database
clients, then run from the `backend` directory:

```powershell
python -m app.backup "C:\secure\backup.sqlite" --database ".\timesheet_poc.db" --confirm-replace
```

The command performs the same validation, saves a local safety backup, and
invalidates sessions. It requires the existing database to be readable and to
have the same schema; it will refuse to replace a damaged or incompatible
database. For recovery from a damaged database, preserve the original database
and its SQLite journal/WAL files and use a trusted compatible backup to create
a separate replacement database before switching files with the backend stopped.

Automatic daily backups, remote storage, and remote backup history are not
configured. A local safety backup does not protect against loss of the server.
The existing demo authentication is not sufficient for production backup
access; change the demo credentials and upgrade authentication before
deploying. Use HTTPS when accessing the panel over a network.

## Backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## Deploy the backend with Dokploy

Create an application from the repository with Dockerfile deployment, set its
root/build context to `backend`, and select `Dockerfile`. The container listens
on port `8000`; configure the Dokploy domain or proxy to forward to that port.
The image runs one Uvicorn worker, which is required for online SQLite restore.

Attach persistent storage to `/data`. The database, auth-generation state, and
pre-restore safety backups are stored there. A bind-mounted host directory must
be writable by container UID `10001`; a named volume is also suitable. Do not
rely on the container filesystem for database persistence.

Set these variables in Dokploy:

- `TIMESHEET_AUTH_SECRET`: a strong random secret, such as the output of
  `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Keep it in
  Dokploy's secret/environment settings, and keep it stable across redeploys.
- `TIMESHEET_CORS_ORIGINS`: comma-separated exact origins of the deployed
  frontend, for example `https://timesheet.example.com`.
- `TIMESHEET_DATABASE_FILE`: optional; defaults to `/data/timesheet_poc.db` in
  this image. Keep the database path under the persistent `/data` mount.

The image intentionally excludes local databases and environment files. For
an existing installation, stop the old backend and copy its database (and any
SQLite `-wal`/`-shm` files, if present) into the persistent volume before the
first start. Otherwise startup initializes a new database with demo data.
Keep an independent backup before migrating. Use HTTPS and replace demo
credentials before exposing the app publicly.

## Frontend
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:5173. API docs: http://localhost:8000/docs.

## Frontend and backend URLs

The defaults keep local development working without environment files: the
frontend calls `/api`, and Vite proxies it to `http://127.0.0.1:8000`. Copy
`frontend\.env.example` to `frontend\.env.development.local` to customize:

- `VITE_API_BASE_URL`: the browser-facing API base, including `/api`. Use
  `/api` for a same-origin reverse proxy, or for example
  `https://api.example.com/api` to call a separately hosted backend directly.
- `VITE_DEV_PROXY_TARGET`: the backend origin used by Vite's development
  proxy, for example `http://127.0.0.1:8000`. It is only used when the browser
  calls `/api` through the Vite development server.

For production, create `frontend\.env.production.local` with the appropriate
`VITE_API_BASE_URL`, then run `npm run build`. Vite embeds `VITE_` variables
at build time: rebuild after changing them, and never put secrets in them.
When using `/api` in production, configure the production web server or
reverse proxy to forward `/api` requests to FastAPI; Vite's proxy is
development-only.

For a separately hosted frontend, set `TIMESHEET_CORS_ORIGINS` on the backend
to a comma-separated list of exact frontend origins, including scheme and
port when applicable, but no paths or trailing slashes. The default permits
localhost and 127.0.0.1 on ports 5173 and 5174. For example, copy
`backend\.env.example` to `backend\.env`, edit it, and start from the backend
directory with `uvicorn app.main:app --reload --port 8000 --env-file .env`.
Alternatively, set the variable in the deployment environment. Restart the
backend after changing it. Local `.env` files are ignored by Git.

The user entry form mirrors Timesheet_Manjula.xlsx: Date, Total Hrs, Type, Fund or Allocation Group, Task, Client Name, Comments, and Process Supported. Manager is read-only. Admin maintains real Funds, Tasks, Clients, Processes, Allocation Groups, and Users. Referenced master records can be deactivated but not deleted.

Users can bulk import `.xlsx` or `.xls` workbooks from My Timesheet. The importer finds the worksheet with the timesheet headers, skips blank and daily-total rows, previews entries, and validates them against active master data before importing. When a fund ID or name matches multiple funds, provide both the ID and name to identify the fund. The Download Template button provides a workbook with the same columns.

Admins can bulk import Funds, Tasks, and Clients from their respective master pages using the **Import** and **Download Template** buttons. The preview identifies existing records and validates all rows before saving; the server creates a batch atomically so validation failures do not leave partial imports.

Users can record full-day or half-day leave by date from My Leave; managers and admins can record it for any active user. Full-day leave reduces capacity by the employee's configured daily hours, and half-day leave reduces it by half. Weekly Utilization supports inclusive start/end dates plus employee and process filters. Export downloads the formatted multi-sheet Excel workbook for those filters; employees can also export their selected week from My Timesheet. Available capacity uses each employee's configured daily capacity (up to eight hours) less the applicable leave reduction.

My Summary defaults to the current Monday–Friday week. Use the date picker or week navigation buttons to view another week's utilization and task and fund breakdowns.

Monthly Utilization is available to employees for their own records, managers for their assigned active employees, and administrators for all active employees. Select a month range, reporting end date, employee, and process to review or export a workbook with one worksheet per employee. Capacity for the final month is calculated only through the reporting end date. The process filter selects employees by their assigned process, as in Weekly Utilization. The chart shows only positive overutilization as orange columns; negative unused capacity remains in the table. Utilization with recorded hours and zero available capacity is shown as N/A on the page and left blank in the workbook and chart.

Admins can add and edit users from Admin > Users, assign a username, initial password, role, active process, daily capacity, and an active manager for USER accounts, and deactivate users. A user with timesheet, leave, or assigned-user history cannot be deleted. Fund IDs and names may be reused individually, but each ID/name pair must be unique. Admin lists show newest records first. Older records without creation timestamps appear after newer records, in descending ID order. Startup migrates the SQLite schema in place; it does not reset the database. Back up the database before upgrading.
