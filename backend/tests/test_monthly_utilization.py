import unittest
from datetime import date
from io import BytesIO
from zipfile import ZipFile

from fastapi import HTTPException
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.main import (
    Base, Entry, Leave, Task, User, build_monthly_utilization_workbook,
    app, create_access_token, db, export_monthly_utilization, monthly_date_ranges,
    monthly_utilization_report,
)


class MonthlyUtilizationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.admin = User(username="admin", name="Admin", role="ADMIN", active=True)
        self.manager = User(username="manager", name="Manager", role="MANAGER", active=True)
        self.other_manager = User(username="other-manager", name="Other Manager", role="MANAGER", active=True)
        self.first = User(username="first", name="First", role="USER", process="OPS", active=True, daily_capacity=8, manager=self.manager)
        self.second = User(username="second", name="Second", role="USER", process="OTHER", active=True, daily_capacity=6, manager=self.manager)
        self.outside = User(username="outside", name="Outside", role="USER", process="OPS", active=True, daily_capacity=8, manager=self.other_manager)
        self.task = Task(name="Task")
        self.db.add_all([self.admin, self.manager, self.other_manager, self.first, self.second, self.outside, self.task])
        self.db.flush()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def add_entry(self, employee, work_date, hours):
        self.db.add(Entry(user_id=employee.id, work_date=work_date, total_hrs=hours,
                          work_type="GENERAL", task_id=self.task.id, process_supported=employee.process))

    def report(self, current_user, start=date(2026, 3, 1), end=date(2026, 4, 3), **filters):
        return monthly_utilization_report(start, end, db=self.db, current_user=current_user, **filters)

    def test_multiple_months_capacity_leave_and_partial_period(self):
        self.db.add_all([
            Leave(user_id=self.first.id, leave_date=date(2026, 3, 2), hours=8),
            Leave(user_id=self.first.id, leave_date=date(2026, 3, 3), hours=4),
        ])
        self.add_entry(self.first, date(2026, 3, 4), 180)
        self.add_entry(self.first, date(2026, 4, 3), 4)
        self.add_entry(self.first, date(2026, 4, 6), 100)
        self.db.flush()
        rows = self.report(self.manager)
        self.assertEqual([row["employee"] for row in rows], ["First", "Second"])
        march, april = rows[0]["months"]
        self.assertEqual((march["scheduled_capacity"], march["leave_hours"], march["available_capacity"]), (176, 12, 164))
        self.assertEqual((march["full_day_leaves"], march["half_day_leaves"]), (1, 1))
        self.assertEqual((march["recorded_hours"], march["missing_extra_hours"]), (180, 16))
        self.assertEqual(march["utilization"], 109.76)
        self.assertEqual((april["available_capacity"], april["recorded_hours"], april["missing_extra_hours"]), (24, 4, -20))
        self.assertEqual((rows[1]["months"][0]["available_capacity"], rows[1]["months"][0]["recorded_hours"]), (132, 0))
        self.assertEqual(rows[1]["months"][1]["available_capacity"], 18)
        self.assertEqual(len(self.report(self.admin, process="OPS")), 2)

    def test_zero_capacity_and_partial_start(self):
        self.db.add(Leave(user_id=self.first.id, leave_date=date(2026, 3, 2), hours=8))
        self.add_entry(self.first, date(2026, 3, 2), 1)
        self.db.flush()
        month = self.report(self.first, date(2026, 3, 2), date(2026, 3, 2))[0]["months"][0]
        self.assertEqual(month["available_capacity"], 0)
        self.assertIsNone(month["utilization"])
        self.assertEqual(month["missing_extra_hours"], 1)
        empty = self.report(self.second, date(2026, 3, 7), date(2026, 3, 8))[0]["months"][0]
        self.assertEqual((empty["available_capacity"], empty["utilization"]), (0, 0))
        self.assertEqual(list(monthly_date_ranges(date(2026, 1, 31), date(2026, 2, 2))),
                         [(date(2026, 1, 31), date(2026, 1, 31)), (date(2026, 2, 1), date(2026, 2, 2))])
        with self.assertRaises(HTTPException):
            self.report(self.admin, date(2026, 4, 1), date(2026, 3, 1))

    def test_authorization_and_process_filter(self):
        self.assertEqual([r["employee"] for r in self.report(self.first)], ["First"])
        self.assertEqual([r["employee"] for r in self.report(self.manager, process="OTHER")], ["Second"])
        for user, forbidden in ((self.first, self.second), (self.manager, self.outside)):
            with self.assertRaises(HTTPException) as error:
                self.report(user, employee_id=forbidden.id)
            self.assertEqual(error.exception.status_code, 403)
            with self.assertRaises(HTTPException) as error:
                export_monthly_utilization(date(2026, 3, 1), date(2026, 4, 3),
                                           employee_id=forbidden.id, db=self.db, current_user=user)
            self.assertEqual(error.exception.status_code, 403)

    def test_workbook_data_and_combined_chart(self):
        self.add_entry(self.first, date(2026, 3, 2), 200)
        self.db.flush()
        rows = self.report(self.manager)
        stream = build_monthly_utilization_workbook(rows, date(2026, 4, 3))
        with ZipFile(stream) as archive:
            chart_xml = archive.read("xl/charts/chart1.xml").decode()
            self.assertIn("<barChart>", chart_xml)
            self.assertIn("<lineChart>", chart_xml)
            self.assertIn("Available Capacity till 03-Apr-26", chart_xml)
            self.assertIn('val="200"', chart_xml)
            self.assertNotIn("<trendline", chart_xml)
            self.assertIn('formatCode="0.0%"', chart_xml)
        stream.seek(0)
        wb = load_workbook(stream)
        self.assertEqual(wb.sheetnames, ["First", "Second"])
        ws = wb["First"]
        self.assertEqual(ws["A6"].value, "Available Capacity")
        self.assertEqual(ws["B6"].value, 176)
        self.assertEqual(ws["B7"].value, 24)
        self.assertEqual(ws["C7"].value, -24)
        self.assertIsNone(ws["C11"].value)
        self.assertTrue(ws.row_dimensions[11].hidden)
        self.assertEqual(len(ws._charts), 1)
        chart = ws._charts[0]
        self.assertEqual(len(chart._charts), 2)
        self.assertEqual(len(chart._charts[0].series), 2)
        self.assertEqual(len(chart._charts[1].series), 1)
        for series_chart in chart._charts:
            labels = series_chart.dLbls
            self.assertTrue(labels.showVal)
            self.assertIs(labels.showLegendKey, False)
            self.assertIs(labels.showSerName, False)
            self.assertIs(labels.showCatName, False)
            self.assertIs(labels.showPercent, False)
        self.assertEqual(chart.x_axis.axPos, "b")
        self.assertEqual(chart.x_axis.tickLblPos, "nextTo")
        for axis in (chart.x_axis, chart.y_axis, chart._charts[1].y_axis):
            self.assertIs(axis.delete, False)
            self.assertEqual(axis.tickLblPos, "nextTo")
            self.assertIs(axis.title.overlay, False)
        self.assertIs(chart.legend.overlay, False)
        self.assertEqual(chart.x_axis.numFmt.formatCode, "mmm-yy")
        self.assertEqual(chart.y_axis.numFmt.formatCode, "0")
        self.assertEqual(chart._charts[1].y_axis.axId, 200)
        self.assertEqual(chart._charts[1].y_axis.numFmt.formatCode, "0.0%")
        self.assertIsNone(chart._charts[1].series[0].trendline)
        self.assertAlmostEqual(ws["B8"].value, rows[0]["months"][0]["utilization"] / 100)
        response = export_monthly_utilization(date(2026, 3, 1), date(2026, 4, 3),
                                              db=self.db, current_user=self.manager)
        self.assertIn("Monthly Utilization_", response.headers["content-disposition"])
        self.assertIn("spreadsheetml", response.media_type)


class MonthlyUtilizationApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.factory = sessionmaker(bind=self.engine)
        self.session = self.factory()
        manager = User(username="manager", name="Manager", role="MANAGER", active=True)
        first = User(username="first", name="First", role="USER", process="OPS", daily_capacity=8, active=True, manager=manager)
        other = User(username="other", name="Other", role="USER", process="OPS", daily_capacity=8, active=True)
        self.session.add_all([manager, first, other])
        self.session.commit()
        self.ids = {user.username: user.id for user in (manager, first, other)}

        def override_db():
            session = self.factory()
            try:
                yield session
            finally:
                session.close()

        app.dependency_overrides[db] = override_db
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        app.dependency_overrides.pop(db, None)
        self.session.close()
        self.engine.dispose()

    def headers(self, username):
        return {"Authorization": f"Bearer {create_access_token(self.ids[username])}"}

    def test_authenticated_report_and_export(self):
        params = {"start_date": "2026-03-01", "end_date": "2026-04-03"}
        endpoint = "/api/reports/monthly-utilization"
        self.assertEqual(self.client.get(endpoint, params=params).status_code, 401)
        for username in ("first", "manager"):
            result = self.client.get(endpoint, params=params, headers=self.headers(username))
            self.assertEqual(result.status_code, 200)
            self.assertEqual([row["employee"] for row in result.json()], ["First"])
            exported = self.client.get(endpoint + "/export", params=params, headers=self.headers(username))
            self.assertEqual(exported.status_code, 200)
            workbook = load_workbook(BytesIO(exported.content))
            self.assertEqual(workbook.sheetnames, ["First"])
            self.assertEqual(workbook["First"]["C6"].value, 24)
            denied = self.client.get(endpoint + "/export",
                                     params={**params, "employee_id": self.ids["other"]},
                                     headers=self.headers(username))
            self.assertEqual(denied.status_code, 403)
        weekly = self.client.get("/api/reports/weekly-utilization", params=params, headers=self.headers("manager"))
        self.assertEqual(weekly.status_code, 200)
        self.assertEqual([row["employee"] for row in weekly.json()], ["First"])


if __name__ == "__main__":
    unittest.main()
