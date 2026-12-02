import unittest
from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.main import (
    AllocationGroup,
    Base,
    Client,
    Entry,
    Fund,
    Leave,
    ProcessMaster,
    Task,
    User,
    app,
    db,
)


class CalendarApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db = self.session_factory()
        app.dependency_overrides[db] = self.override_db
        self.client = TestClient(app)

        self.manager = User(
            username="calendar-manager",
            password="test",
            name="Calendar Manager",
            role="MANAGER",
            process="ALL",
            active=True,
        )
        self.other_manager = User(
            username="other-manager",
            password="test",
            name="Other Manager",
            role="MANAGER",
            process="ALL",
            active=True,
        )
        self.admin = User(
            username="calendar-admin",
            password="test",
            name="Calendar Admin",
            role="ADMIN",
            process="ALL",
            active=True,
        )
        self.db.add_all([self.manager, self.other_manager, self.admin])
        self.db.flush()

        self.employee = User(
            username="calendar-user",
            password="test",
            name="Calendar User",
            role="USER",
            process="OPS",
            daily_capacity=6,
            active=True,
            manager_id=self.manager.id,
        )
        self.other_employee = User(
            username="other-user",
            password="test",
            name="Other User",
            role="USER",
            process="OPS",
            active=True,
            manager_id=self.other_manager.id,
        )
        self.inactive_employee = User(
            username="inactive-user",
            password="test",
            name="Inactive User",
            role="USER",
            process="OPS",
            active=False,
            manager_id=self.manager.id,
        )
        self.db.add_all([self.employee, self.other_employee, self.inactive_employee])
        self.fund = Fund(
            code="F-101",
            name="Calendar Fund",
            fund_type="VC",
            process_supported="OPS",
            active=True,
        )
        self.group = AllocationGroup(
            name="Calendar Allocation",
            process_supported="OPS",
            active=True,
        )
        self.task = Task(name="Calendar Task", process_supported="OPS", active=True)
        self.client_record = Client(name="Calendar Client", active=True)
        self.process = ProcessMaster(name="OPS", active=True)
        self.db.add_all(
            [
                self.fund,
                self.group,
                self.task,
                self.client_record,
                self.process,
            ]
        )
        self.db.flush()
        self.db.add_all(
            [
                Entry(
                    user_id=self.employee.id,
                    work_date=date(2026, 3, 2),
                    total_hrs=2,
                    work_type="GENERAL",
                    fund_id=self.fund.id,
                    task_id=self.task.id,
                    client_id=self.client_record.id,
                    comments="Prepared report",
                    process_supported="OPS",
                ),
                Entry(
                    user_id=self.employee.id,
                    work_date=date(2026, 3, 2),
                    total_hrs=1,
                    work_type="GENERAL",
                    allocation_group_id=self.group.id,
                    task_id=self.task.id,
                    process_supported="OPS",
                ),
                Entry(
                    user_id=self.other_employee.id,
                    work_date=date(2026, 3, 2),
                    total_hrs=5,
                    work_type="GENERAL",
                    fund_id=self.fund.id,
                    task_id=self.task.id,
                    process_supported="OPS",
                ),
                Leave(
                    user_id=self.employee.id,
                    leave_date=date(2026, 3, 2),
                    hours=8,
                ),
                Leave(
                    user_id=self.employee.id,
                    leave_date=date(2026, 3, 3),
                    hours=4,
                ),
            ]
        )
        self.db.commit()

    def tearDown(self):
        app.dependency_overrides.pop(db, None)
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def override_db(self):
        session = self.session_factory()
        try:
            yield session
        finally:
            session.close()

    def auth_headers(self, username):
        response = self.client.post(
            "/api/login",
            json={"username": username, "password": "test"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("password", response.json()["user"])
        return {
            "Authorization": f"Bearer {response.json()['access_token']}",
        }

    def calendar_response(self, username, **params):
        return self.client.get(
            "/api/calendar",
            params={
                "start_date": "2026-03-01",
                "end_date": "2026-03-31",
                **params,
            },
            headers=self.auth_headers(username),
        )

    def test_user_calendar_contains_only_own_work_and_leave(self):
        response = self.calendar_response("calendar-user")

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["scope"], "MY")
        self.assertEqual(
            [employee["id"] for employee in data["employees"]],
            [self.employee.id],
        )
        self.assertTrue(
            all(event["user_id"] == self.employee.id for event in data["events"])
        )
        work_event = next(
            event for event in data["events"] if event["event_type"] == "WORK"
        )
        self.assertEqual(work_event["fund_code"], "F-101")
        self.assertEqual(work_event["task_name"], "Calendar Task")
        self.assertEqual(work_event["client_name"], "Calendar Client")
        self.assertEqual(work_event["comments"], "Prepared report")
        self.assertEqual(
            {event["event_type"] for event in data["events"]},
            {"WORK", "LEAVE"},
        )

    def test_user_cannot_filter_calendar_or_entries_to_another_employee(self):
        calendar_response = self.calendar_response(
            "calendar-user",
            employee_id=self.other_employee.id,
        )
        entries_response = self.client.get(
            "/api/entries",
            params={"user_id": self.other_employee.id},
            headers=self.auth_headers("calendar-user"),
        )

        self.assertEqual(calendar_response.status_code, 403)
        self.assertEqual(entries_response.status_code, 403)

    def test_calendar_filters_work_entries_without_hiding_leave(self):
        response = self.calendar_response(
            "calendar-user",
            fund_id=self.fund.id,
            process="OPS",
        )

        self.assertEqual(response.status_code, 200)
        events = response.json()["events"]
        work_events = [event for event in events if event["event_type"] == "WORK"]
        leave_events = [event for event in events if event["event_type"] == "LEAVE"]
        self.assertEqual(len(work_events), 1)
        self.assertEqual(work_events[0]["fund_id"], self.fund.id)
        self.assertEqual(len(leave_events), 2)

    def test_user_cannot_create_entry_or_query_leave_for_another_employee(self):
        headers = self.auth_headers("calendar-user")
        entry_response = self.client.post(
            "/api/entries",
            headers=headers,
            json={
                "user_id": self.other_employee.id,
                "work_date": "2026-03-04",
                "total_hrs": 1,
                "work_type": "GENERAL",
                "allocation_group_id": self.group.id,
                "task_id": self.task.id,
                "process_supported": "OPS",
            },
        )
        leave_response = self.client.get(
            "/api/leaves",
            params={"user_id": self.other_employee.id},
            headers=headers,
        )
        report_response = self.client.get(
            "/api/reports/weekly-utilization",
            params={
                "start_date": "2026-03-01",
                "end_date": "2026-03-31",
                "employee_id": self.other_employee.id,
            },
            headers=headers,
        )

        self.assertEqual(entry_response.status_code, 403)
        self.assertEqual(leave_response.status_code, 403)
        self.assertEqual(report_response.status_code, 403)

    def test_manager_sees_only_assigned_active_users(self):
        response = self.calendar_response("calendar-manager")

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["scope"], "TEAM")
        self.assertEqual(
            [employee["id"] for employee in data["employees"]],
            [self.employee.id],
        )
        self.assertTrue(
            all(event["user_id"] == self.employee.id for event in data["events"])
        )
        self.assertNotIn(
            self.inactive_employee.id,
            [employee["id"] for employee in data["employees"]],
        )

    def test_manager_cannot_view_employee_assigned_to_another_manager(self):
        response = self.calendar_response(
            "calendar-manager",
            employee_id=self.other_employee.id,
        )
        self.assertEqual(response.status_code, 403)

    def test_admin_sees_all_active_employees_but_not_inactive_accounts(self):
        response = self.calendar_response("calendar-admin")

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["scope"], "ORGANIZATION")
        employee_ids = {employee["id"] for employee in data["employees"]}
        self.assertEqual(employee_ids, {self.employee.id, self.other_employee.id})
        self.assertNotIn(
            self.inactive_employee.id,
            {employee["user_id"] for employee in data["events"]},
        )

    def test_leave_hours_use_employee_daily_capacity(self):
        response = self.calendar_response("calendar-user")
        leave_events = [
            event
            for event in response.json()["events"]
            if event["event_type"] == "LEAVE"
        ]

        self.assertEqual(
            [(event["leave_type"], event["hours"]) for event in leave_events],
            [("FULL_DAY", 6), ("HALF_DAY", 3)],
        )
        march_second_total = next(
            row
            for row in response.json()["daily_totals"]
            if row["date"] == "2026-03-02"
        )
        self.assertEqual(march_second_total["recorded_hours"], 3)
        self.assertEqual(march_second_total["leave_hours"], 6)

    def test_calendar_validates_required_scope_and_date_ranges(self):
        no_token = self.client.get(
            "/api/calendar",
            params={"start_date": "2026-03-01", "end_date": "2026-03-31"},
        )
        reversed_range = self.calendar_response(
            "calendar-user",
            start_date="2026-03-31",
            end_date="2026-03-01",
        )
        long_range = self.calendar_response(
            "calendar-user",
            start_date="2026-01-01",
            end_date="2026-04-04",
        )

        self.assertEqual(no_token.status_code, 401)
        self.assertEqual(reversed_range.status_code, 400)
        self.assertEqual(long_range.status_code, 400)

    def test_manager_assignment_requires_an_active_manager_and_user_role(self):
        manager_headers = self.auth_headers("calendar-manager")
        admin_headers = self.auth_headers("calendar-admin")
        payload = {
            "username": "new-assigned-user",
            "password": "test",
            "name": "New Assigned User",
            "role": "USER",
            "process": "OPS",
            "daily_capacity": 8,
            "active": True,
            "manager_id": self.manager.id,
        }

        forbidden = self.client.post(
            "/api/users",
            json=payload,
            headers=manager_headers,
        )
        created = self.client.post(
            "/api/users",
            json=payload,
            headers=admin_headers,
        )

        self.assertEqual(forbidden.status_code, 403)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json()["manager_id"], self.manager.id)

        created_user = created.json()
        self_assignment = self.client.put(
            f"/api/users/{created_user['id']}",
            headers=admin_headers,
            json={
                "username": created_user["username"],
                "name": created_user["name"],
                "role": "USER",
                "process": "OPS",
                "daily_capacity": 8,
                "active": True,
                "manager_id": created_user["id"],
            },
        )
        inactive_manager = self.client.post(
            "/api/users",
            headers=admin_headers,
            json={
                **payload,
                "username": "invalid-manager-user",
                "manager_id": self.inactive_employee.id,
            },
        )
        assigned_manager = self.client.post(
            "/api/users",
            headers=admin_headers,
            json={
                **payload,
                "username": "manager-with-parent",
                "role": "MANAGER",
                "process": "ALL",
                "manager_id": self.manager.id,
            },
        )
        self.assertEqual(self_assignment.status_code, 400)
        self.assertEqual(inactive_manager.status_code, 400)
        self.assertEqual(assigned_manager.status_code, 400)

        manager_payload = {
            "username": self.manager.username,
            "name": self.manager.name,
            "role": "MANAGER",
            "process": "ALL",
            "daily_capacity": 8,
            "active": False,
            "manager_id": None,
        }
        deactivate_manager = self.client.put(
            f"/api/users/{self.manager.id}",
            headers=admin_headers,
            json=manager_payload,
        )
        delete_manager = self.client.delete(
            f"/api/users/{self.manager.id}",
            headers=admin_headers,
        )
        self.assertEqual(deactivate_manager.status_code, 400)
        self.assertEqual(delete_manager.status_code, 400)


if __name__ == "__main__":
    unittest.main()
