import unittest
from datetime import date, timedelta

from fastapi import HTTPException
from openpyxl import load_workbook
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import (
    AllocationGroup,
    Base,
    Entry,
    EntryIn,
    Fund,
    Leave,
    LeaveIn,
    MasterIn,
    ProcessMaster,
    Task,
    User,
    UserCreate,
    UserUpdate,
    build_full_utilization_workbook,
    create_entry,
    create_leave,
    create_user,
    delete_user,
    export_full_utilization_workbook,
    master_add,
    master_delete,
    update_user,
    weekday_count,
    weekly_utilization_report,
)


class WeeklyUtilizationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.employee = User(
            username="report-user",
            password="test",
            name="Report User",
            role="USER",
            process="OPS",
            active=True,
        )
        self.admin = User(
            username="report-admin",
            password="test",
            name="Report Admin",
            role="ADMIN",
            process="ALL",
            active=True,
        )
        self.task = Task(name="Report Task")
        self.process = ProcessMaster(name="OPS", active=True)
        self.allocation_group = AllocationGroup(
            name="Report Group",
            process_supported="OPS",
            active=True,
        )
        self.db.add_all(
            [
                self.employee,
                self.admin,
                self.task,
                self.process,
                self.allocation_group,
            ]
        )
        self.db.flush()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_leave_reduces_weekday_capacity_and_date_range_filters_entries(self):
        start_date = date(2026, 3, 2)
        end_date = date(2026, 3, 8)
        for day_offset in (0, 2, 3, 4):
            self.db.add(
                Entry(
                    user_id=self.employee.id,
                    work_date=start_date + timedelta(days=day_offset),
                    total_hrs=8,
                    work_type="GENERAL",
                    task_id=self.task.id,
                    process_supported="OPS",
                )
            )
        self.db.add(
            Entry(
                user_id=self.employee.id,
                work_date=end_date + timedelta(days=1),
                total_hrs=7,
                work_type="GENERAL",
                task_id=self.task.id,
                process_supported="OPS",
            )
        )
        self.db.add(
            Leave(
                user_id=self.employee.id,
                leave_date=start_date + timedelta(days=1),
                hours=8,
            )
        )
        self.db.commit()

        report = weekly_utilization_report(
            start_date,
            end_date,
            db=self.db,
            current_user=self.admin,
        )[0]

        self.assertEqual(weekday_count(start_date, end_date), 5)
        self.assertEqual(report["scheduled_capacity"], 40)
        self.assertEqual(report["leave_hours"], 8)
        self.assertEqual(report["available_capacity"], 32)
        self.assertEqual(report["actual_hours"], 32)
        self.assertEqual(report["utilization"], 100)

    def test_full_week_leave_has_zero_utilization_capacity(self):
        start_date = date(2026, 3, 2)
        end_date = date(2026, 3, 8)
        for day_offset in range(5):
            self.db.add(
                Leave(
                    user_id=self.employee.id,
                    leave_date=start_date + timedelta(days=day_offset),
                    hours=8,
                )
            )
        self.db.commit()

        report = weekly_utilization_report(
            start_date,
            end_date,
            db=self.db,
            current_user=self.admin,
        )[0]

        self.assertEqual(report["available_capacity"], 0)
        self.assertEqual(report["utilization"], 0)
        self.assertEqual(report["status"], "ON_LEAVE")

    def test_reversed_date_range_is_rejected(self):
        with self.assertRaises(HTTPException):
            weekly_utilization_report(
                date(2026, 3, 8),
                date(2026, 3, 2),
                db=self.db,
                current_user=self.admin,
            )

    def test_leave_entry_rejects_more_than_full_day_and_weekends(self):
        create_leave(
            LeaveIn(
                user_id=self.employee.id,
                leave_date=date(2026, 3, 2),
                hours=4,
            ),
            self.db,
            current_user=self.employee,
        )
        create_leave(
            LeaveIn(
                user_id=self.employee.id,
                leave_date=date(2026, 3, 2),
                hours=4,
            ),
            self.db,
            current_user=self.employee,
        )
        with self.assertRaises(HTTPException):
            create_leave(
                LeaveIn(
                    user_id=self.employee.id,
                    leave_date=date(2026, 3, 2),
                    hours=4,
                ),
                self.db,
                current_user=self.employee,
            )
        with self.assertRaises(HTTPException):
            create_leave(
                LeaveIn(
                    user_id=self.employee.id,
                    leave_date=date(2026, 3, 7),
                    hours=1,
                ),
                self.db,
                current_user=self.admin,
            )

    def test_admin_can_create_user_and_duplicate_usernames_are_rejected(self):
        payload = UserCreate(
            username="new-user",
            password="initial-password",
            name="New User",
            role="USER",
            process="OPS",
        )

        created = create_user(payload, self.db, current_user=self.admin)

        self.assertEqual(created["username"], "new-user")
        self.assertEqual(created["name"], "New User")
        self.assertEqual(created["role"], "USER")
        self.assertEqual(created["daily_capacity"], 8)
        self.assertNotIn("password", created)
        with self.assertRaises(HTTPException) as error:
            create_user(payload, self.db, current_user=self.admin)
        self.assertEqual(error.exception.status_code, 409)

    def test_daily_capacity_is_used_in_leave_aware_reports(self):
        self.employee.daily_capacity = 6
        self.db.add(
            Leave(
                user_id=self.employee.id,
                leave_date=date(2026, 3, 2),
                hours=4,
            )
        )
        self.db.commit()

        report = weekly_utilization_report(
            date(2026, 3, 2),
            date(2026, 3, 8),
            db=self.db,
            current_user=self.admin,
        )[0]

        self.assertEqual(report["daily_capacity"], 6)
        self.assertEqual(report["scheduled_capacity"], 30)
        self.assertEqual(report["half_day_leaves"], 1)
        self.assertEqual(report["leave_hours"], 3)
        self.assertEqual(report["available_capacity"], 27)

    def test_leave_duration_uses_employee_daily_capacity(self):
        self.employee.daily_capacity = 7
        full_day = create_leave(
            LeaveIn(
                user_id=self.employee.id,
                leave_date=date(2026, 3, 2),
                hours=8,
            ),
            self.db,
            current_user=self.employee,
        )
        half_day = create_leave(
            LeaveIn(
                user_id=self.employee.id,
                leave_date=date(2026, 3, 3),
                hours=4,
            ),
            self.db,
            current_user=self.employee,
        )

        self.assertEqual((full_day["leave_type"], full_day["hours"]), ("FULL_DAY", 7))
        self.assertEqual((half_day["leave_type"], half_day["hours"]), ("HALF_DAY", 3.5))

        report = weekly_utilization_report(
            date(2026, 3, 2),
            date(2026, 3, 3),
            db=self.db,
            current_user=self.admin,
        )[0]
        self.assertEqual(report["full_day_leaves"], 1)
        self.assertEqual(report["half_day_leaves"], 1)
        self.assertEqual(report["leave_hours"], 10.5)
        self.assertEqual(report["available_capacity"], 3.5)

    def test_over_capacity_work_is_saved_and_reported_with_partial_leave(self):
        leave_date = date(2026, 3, 2)
        create_entry(
            EntryIn(
                user_id=self.employee.id,
                work_date=leave_date,
                total_hrs=8.06,
                work_type="GENERAL",
                allocation_group_id=self.allocation_group.id,
                task_id=self.task.id,
                process_supported="OPS",
            ),
            self.db,
            current_user=self.employee,
        )

        create_leave(
            LeaveIn(
                user_id=self.employee.id,
                leave_date=leave_date,
                hours=4,
            ),
            self.db,
            current_user=self.employee,
        )

        report = weekly_utilization_report(
            leave_date,
            leave_date,
            db=self.db,
            current_user=self.admin,
        )[0]
        self.assertEqual(report["actual_hours"], 8.06)
        self.assertEqual(report["available_capacity"], 4)
        self.assertEqual(report["missing_extra_hours"], 4.06)
        self.assertEqual(report["utilization"], 201.5)
        self.assertEqual(report["status"], "ABOVE_CAPACITY")

        with self.assertRaises(HTTPException):
            create_leave(
                LeaveIn(
                    user_id=self.employee.id,
                    leave_date=leave_date,
                    hours=4,
                ),
                self.db,
                current_user=self.employee,
            )

        full_leave_date = date(2026, 3, 3)
        create_leave(
            LeaveIn(
                user_id=self.employee.id,
                leave_date=full_leave_date,
                hours=8,
            ),
            self.db,
            current_user=self.employee,
        )
        with self.assertRaises(HTTPException):
            create_entry(
                EntryIn(
                    user_id=self.employee.id,
                    work_date=full_leave_date,
                    total_hrs=0.25,
                    work_type="GENERAL",
                    allocation_group_id=self.allocation_group.id,
                    task_id=self.task.id,
                    process_supported="OPS",
                ),
                self.db,
                current_user=self.employee,
            )

        with self.assertRaises(HTTPException):
            create_entry(
                EntryIn(
                    user_id=self.employee.id,
                    work_date=leave_date,
                    total_hrs=16,
                    work_type="GENERAL",
                    allocation_group_id=self.allocation_group.id,
                    task_id=self.task.id,
                    process_supported="OPS",
                ),
                self.db,
                current_user=self.employee,
            )

    def test_workbook_opens_and_category_hours_reconcile(self):
        fund = Fund(
            code="F-1",
            name="Fund One",
            fund_type="VC",
            process_supported="OPS",
            active=True,
        )
        group = AllocationGroup(
            name="Shared Group",
            process_supported="OPS",
            active=True,
        )
        self.db.add_all([fund, group])
        self.db.flush()
        for hours, fund_id, group_id in (
            (2, fund.id, None),
            (3, None, group.id),
            (1, None, None),
        ):
            self.db.add(
                Entry(
                    user_id=self.employee.id,
                    work_date=date(2026, 3, 2),
                    total_hrs=hours,
                    work_type="GENERAL",
                    fund_id=fund_id,
                    allocation_group_id=group_id,
                    task_id=self.task.id,
                    process_supported="OPS",
                )
            )
        self.db.commit()

        stream = build_full_utilization_workbook(
            self.db,
            date(2026, 3, 2),
            date(2026, 3, 8),
        )
        workbook = load_workbook(stream, data_only=True)

        self.assertIn("TIMESHEETS", workbook.sheetnames)
        self.assertIn("Weekly Summary", workbook.sheetnames)
        summary = workbook["Monthly Summary"]
        recorded = summary.cell(5, 12).value
        categories = sum(summary.cell(5, column).value for column in (15, 16, 17))
        self.assertEqual(recorded, 6)
        self.assertEqual(categories, recorded)
        self.assertEqual(workbook["Weekly Summary"].cell(5, 5).value, 40)

    def test_workbook_export_applies_employee_and_process_filters(self):
        response = export_full_utilization_workbook(
            date(2026, 3, 2),
            date(2026, 3, 8),
            employee_id=self.employee.id,
            process="OPS",
            db=self.db,
            current_user=self.admin,
        )
        self.assertIn("spreadsheetml", response.media_type)
        self.assertIn("Weekly Utilization Tracker_", response.headers["content-disposition"])

        with self.assertRaises(HTTPException) as error:
            export_full_utilization_workbook(
                date(2026, 3, 2),
                date(2026, 3, 8),
                employee_id=self.employee.id,
                process="OTHER",
                db=self.db,
                current_user=self.admin,
            )
        self.assertEqual(error.exception.status_code, 404)

    def test_user_update_capacity_and_delete_history_protection(self):
        created = create_user(
            UserCreate(
                username="managed-user",
                password="initial-password",
                name="Managed User",
                role="USER",
                process="OPS",
            ),
            self.db,
            current_user=self.admin,
        )
        updated = update_user(
            created["id"],
            UserUpdate(
                username="managed-user",
                name="Managed User",
                role="USER",
                process="OPS",
                daily_capacity=6,
                active=False,
            ),
            self.db,
            current_user=self.admin,
        )
        self.assertEqual(updated["daily_capacity"], 6)
        self.assertFalse(updated["active"])

        self.db.add(
            Leave(
                user_id=created["id"],
                leave_date=date(2026, 3, 2),
                hours=4,
            )
        )
        self.db.commit()
        with self.assertRaises(HTTPException):
            delete_user(created["id"], self.db, current_user=self.admin)

    def test_master_dispatcher_rejects_placeholder_funds_and_protects_references(self):
        with self.assertRaises(HTTPException) as error:
            master_add(
                "funds",
                MasterIn(code="-", name="Not a Fund"),
                self.db,
                current_user=self.admin,
            )
        self.assertEqual(error.exception.status_code, 400)

        master_add(
            "funds",
            MasterIn(
                code="F-2",
                name="Fund Two",
                fund_type="VC",
                process_supported="OPS",
            ),
            self.db,
            current_user=self.admin,
        )
        fund = self.db.query(Fund).filter(Fund.code == "F-2").one()
        self.db.add(
            Entry(
                user_id=self.employee.id,
                work_date=date(2026, 3, 2),
                total_hrs=1,
                work_type="GENERAL",
                fund_id=fund.id,
                task_id=self.task.id,
                process_supported="OPS",
            )
        )
        self.db.commit()

        with self.assertRaises(HTTPException) as error:
            master_delete("funds", fund.id, self.db, current_user=self.admin)
        self.assertEqual(error.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
