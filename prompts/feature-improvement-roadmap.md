# Feature Improvement Roadmap

This is a proposed implementation backlog based on the current code. None of
these changes are implemented by this document. Priorities reflect data access
and correctness risks first, then reporting and scale.

## P0 — Enforce authentication and authorization

**Current implementation:** Login compares plain-text passwords and returns a
user object. The client stores it in React state. API handlers do not check
roles or entry ownership; `user_id` is accepted from request data and role
controls are only in the frontend.

**Implementation:**

- Store password hashes and verify passwords through a dedicated auth service.
- Establish a server-verified session or token and attach the authenticated
  identity to API requests.
- Add backend dependencies for role checks and entry ownership. Derive
  `user_id` from the authenticated identity for employee operations instead of
  trusting the request body.
- Define the manager's authorized team scope before implementing manager
  access; the current schema has no team-membership relation.

**Acceptance checks:** Unauthenticated requests are rejected; users can read
and change only their own entries; manager access is limited to the configured
team; admin-only operations reject other roles. Cover these cases with API
tests.

## P0 — Correct master-data routing and finish entry lifecycle

**Current implementation:** Generic `/admin/{kind}` handlers are registered
before specialized handlers and treat any kind except `funds` as `Task`.
Overlapping client, process, and allocation-group writes can therefore modify
task records. The UI also calls `DELETE /entries/{entry_id}`, which the backend
does not implement.

**Implementation:**

- Replace dynamic master handlers with explicit, model-specific routes and
  request schemas, or otherwise ensure every route resolves to the intended
  model. Implement consistent create, update, list, activate/deactivate, and
  delete behavior for funds, tasks, clients, processes, and allocation groups.
- Make database rules and API validation consistently prevent invalid
  references and deletion of master records used by entries. Prefer
  deactivation when historical entries depend on a record.
- Implement the entry delete/archive operation called by the UI. Decide
  whether deletion is permanent or retained as an audit record, and enforce
  owner/admin permission on the backend.
- Remove duplicate route definitions and verify route registration order.

**Acceptance checks:** API tests verify each master operation changes only its
own table, duplicate keys return a clear client error, referenced records
cannot be destructively removed, and entry deletion returns a documented
success or error response.

## P1 — Make reporting period-aware and capacity configurable

**Current implementation:** Routes and pages are named “weekly,” but report
handlers aggregate all entry dates. Expected hours are selected using employee
names in code, and the legacy `/summary` route uses a different capacity rule.

**Implementation:**

- Define the reporting period contract (week start day, timezone, and accepted
  date parameters). Add a required `week_start` or explicit `start_date` and
  `end_date` filter to report requests.
- Calculate totals only from entries in the selected period.
- Move expected capacity out of employee-name conditionals into configurable
  employee or calendar data. Define treatment of holidays, leave, and
  part-time schedules before calculating expected hours.
- Consolidate `/summary` and weekly report calculations so all screens use
  one calculation service and one set of definitions.

**Acceptance checks:** Test period boundaries, no-entry users, changed capacity,
utilization thresholds, and consistent values between summary and utilization
responses.

## P1 — Strengthen entry and import validation

**Current implementation:** Entry validation checks hour bounds and that the
  selected lookup records are active. It does not enforce that a fund, task, or
  allocation group supports the submitted process. Excel parsing and preview
  are client-side.

**Implementation:**

- Centralize entry validation in the backend and enforce supported-process
  compatibility for selected master records.
- Keep the client preview, but return structured row-level errors from the
  import API with source row numbers and field names.
- Preserve atomic batch behavior: reject the batch without partial inserts
  when any row is invalid or persistence fails.
- Define duplicate-import behavior (reject, skip, or allow) before adding
  duplicate detection; apply the same rule to single and bulk entry APIs.
- Validate workbook content and size at the API boundary if uploads are moved
  to the backend; do not treat the browser preview as authoritative.

**Acceptance checks:** Cover inactive/missing masters, process mismatch,
malformed dates, invalid hours, duplicate rows under the chosen policy, and a
batch containing both valid and invalid rows. Confirm the batch outcome is
consistent and errors identify the source row.

## P2 — Scale data loading and improve recovery

**Current implementation:** Entry and report endpoints return unpaginated
collections. `Portal.jsx` fetches all shared data through one `Promise.all`,
so one failed request blocks the whole workspace.

**Implementation:**

- Add server-side pagination, sorting, and filters for entries and master
  lists. Apply date and employee filters to report queries in SQL rather than
  loading all records before aggregation.
- Return stable pagination metadata and enforce sensible page-size limits.
- Load unrelated page resources independently or provide a dashboard endpoint
  for the selected page, with clear retry behavior for partial failures.
- Add database indexes for frequently filtered entry fields after measuring
  the target query patterns.

**Acceptance checks:** Verify filters and pagination produce stable results,
report totals match filtered entry data, and a failed lookup request does not
hide unrelated pages.

## P2 — Add regression tests, migrations, and configuration

**Current implementation:** Runtime models, migrations, seed data, and routes
are concentrated in `backend/app/main.py`; parallel model/schema/database
modules are not used by that entry point. Schema changes are made by
hand-written startup checks. No maintained backend test cases are present.

**Implementation:**

- Establish automated backend tests for authentication, entry validation,
  master-data CRUD, route selection, imports, and report calculations. Add
  frontend tests for role navigation, entry editing, and import preview.
- Move schema evolution to versioned migrations and test upgrades from an
  existing SQLite database.
- Separate runtime configuration (database URL, frontend API target, and
  allowed origins) from source constants. Keep demo seeding explicit and
  disabled or replaced for production deployments.
- Consolidate the runtime models, schemas, database session, and route modules
  so there is one clear source of truth.

**Acceptance checks:** A clean database can be initialized reproducibly;
existing databases upgrade through ordered migrations; tests run in a
repeatable local/CI command; production configuration does not rely on demo
credentials or development defaults.
