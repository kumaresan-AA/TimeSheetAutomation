# Current Project Implementation Reference

Use this document as a code-grounded reference when implementing changes in
this repository. It describes the current implementation only; treat noted
limitations as existing behavior, not as intended design.

## Application layout

- `backend/app/main.py` is the active FastAPI entry point. It defines the
  SQLAlchemy models, Pydantic request schemas, database session, seed routine,
  API routes, and report calculations in one module.
- `backend/app/database.py`, `backend/app/models.py`, and
  `backend/app/schemas.py` exist separately but are not imported by
  `backend/app/main.py`; do not assume they define the runtime API or schema.
- `frontend/src/main.jsx` mounts the React app with the MUI theme and an error
  boundary. `Login` or `Portal` is displayed based on React state.
- `frontend/src/api.js` configures Axios with `/api` as the base URL.
  `frontend/vite.config.js` proxies `/api` to `http://127.0.0.1:8000` during
  local development.
- `frontend/src/components/Portal.jsx` owns role-based navigation and loads
  lookup data, entries, and reports. Pages are components selected by local
  state rather than a URL router.

## Runtime and persistence

- Python dependencies are listed in `backend/requirements.txt`; the backend
  uses FastAPI, Uvicorn, SQLAlchemy, and Pydantic. The code uses Python 3.10+
  syntax.
- The frontend is a Vite/React application. `frontend/package.json` provides
  `dev`, `build`, and `format` scripts.
- SQLite is stored at `backend/timesheet_poc.db`, resolved relative to
  `backend/app/main.py`.
- On import, `main.py` migrates a small set of legacy columns, calls
  `Base.metadata.create_all(engine)`, and seeds initial records if they do not
  already exist.
- The runtime models are `User`, `Fund`, `Task`, `Client`, `ProcessMaster`,
  `AllocationGroup`, and `Entry`. An entry refers to one user and task, and can
  optionally refer to a fund or allocation group and a client.

### Entry contract

`EntryIn` contains `user_id`, `work_date`, `total_hrs`, `work_type`, `fund_id`,
`allocation_group_id`, `task_id`, `client_id`, `comments`, and
`process_supported`.

- `total_hrs` must be greater than zero and at most 24.
- Exactly one of `fund_id` and `allocation_group_id` is required.
- The selected fund or allocation group, task, and optional client must exist
  and be active.
- Bulk entry requests must contain at least one entry. The backend validates
  all rows before adding them and commits the batch together.

## Frontend behavior

- Roles are `USER`, `MANAGER`, and `ADMIN`. `Portal.jsx` selects default page
  and navigation from the role:
  - `USER`: My Timesheet and My Summary.
  - `MANAGER`: Team Timesheets, Weekly Timesheet, and Weekly Utilization.
  - `ADMIN`: master pages, All Entries, and reports.
- Login posts username and password to `/api/login`; the returned user is kept
  in React state and is lost on reload.
- The entry dialog creates with `POST /api/entries` and edits with
  `PUT /api/entries/{entry_id}`.
- Excel import is implemented in
  `frontend/src/components/BulkImportDialog.jsx` using SheetJS. It scans
  worksheets for normalized date, hours, and task headers; resolves values
  against active master data; previews rows; then posts to
  `/api/entries/bulk`. The template columns are Date, Total Hrs, Type, Fund,
  ID, Task, Client Name, Comments (if any), and Process Supported.

## API routes

All routes below are prefixed with `/api`.

| Route | Current purpose |
| --- | --- |
| `POST /login` | Checks seeded username/password and returns user fields other than the password. |
| `GET /users` | Lists users. |
| `GET /funds` | Lists fund records; see the duplicate-route constraint below. |
| `GET /tasks` | Lists tasks; supports `active_only`. |
| `GET /clients` | Lists clients; supports `active_only`. |
| `GET /processes` | Lists processes; supports `active_only`. |
| `GET /allocation-groups` | Lists allocation groups; supports `active_only`. |
| `GET /entries` | Lists entries, optionally filtered by `user_id`. |
| `POST /entries` | Validates and creates one entry. |
| `POST /entries/bulk` | Validates and creates a batch of entries. |
| `PUT /entries/{entry_id}` | Validates and updates an entry. |
| `GET /summary` | Legacy all-user aggregate, separate from the report pages. |
| `GET /reports/weekly-timesheet` | Returns user totals and task, fund, and allocation breakdowns. |
| `GET /reports/weekly-utilization` | Projects weekly-timesheet totals into capacity and utilization fields. |
| `/admin/...` | Master-data write routes; generic/specialized overlaps are described below. |

Interactive API documentation is served at `/docs`.

## Report calculations

The weekly report handlers currently sum all entries in the database; they do
not filter entries by week or date range. They include active users with role
`USER`.

- Expected hours are hard-coded to 133 for Manjula and Govind and 147 for other
  included users.
- Utilization is recorded hours divided by expected hours, multiplied by 100.
- Status is `ABOVE_CAPACITY` above 100%, `ON_TRACK` at 80% through 100%, and
  `BELOW_CAPACITY` below 80%.
- The separate legacy `/summary` route uses 133 hours for Manjula and 147 for
  all other users, so its capacity rule differs from the weekly report.

## Existing implementation constraints

- Authentication is a demo implementation: seeded passwords are stored as
  plain strings, no session/token is issued, and API routes do not enforce
  user roles or entry ownership. Role restrictions are applied in frontend
  navigation only.
- The timesheet UI calls `DELETE /api/entries/{entry_id}`, but the backend does
  not define that route.
- `/api/funds` is registered twice. The earlier handler is the one matched and
  returns only `id`, `code`, `name`, and `active`; the later handler's fund
  type and supported-process fields are not returned by that path.
- Generic admin routes are registered before specialized routes with the same
  path shape. The generic handlers treat `funds` as `Fund` and every other
  `kind` as `Task`. As a result, shared-master-page writes for clients,
  processes, and allocation groups can operate on task records. Fund writes
  through the earlier generic route do not update fund type or supported
  process. Verify route registration and request model before changing these
  handlers.
