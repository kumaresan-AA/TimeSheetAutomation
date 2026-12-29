import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.main as main


class AdminMasterTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
        )
        main.Base.metadata.create_all(self.engine)
        self.sessions = sessionmaker(bind=self.engine)
        with self.sessions() as session:
            session.add(main.User(username="admin-test", password="test", name="Admin", role="ADMIN", active=True))
            session.commit()
        main.app.dependency_overrides[main.db] = self.override_db
        main.app.dependency_overrides[main.get_db] = self.override_db
        self.client = TestClient(main.app)
        token = self.client.post("/api/login", json={"username": "admin-test", "password": "test"}).json()["access_token"]
        self.headers = {"Authorization": f"Bearer {token}"}

    def override_db(self):
        with self.sessions() as session:
            yield session

    def tearDown(self):
        main.app.dependency_overrides.clear()
        self.client.close()
        self.engine.dispose()

    def test_fund_pair_uniqueness_on_create_and_edit(self):
        first = {"code": "1001", "name": "ABC Fund"}
        second = {"code": "1001", "name": "XYZ Fund"}
        same_name = {"code": "1002", "name": "ABC Fund"}
        for payload in (first, second, same_name):
            self.assertEqual(self.client.post("/api/admin/funds", json=payload, headers=self.headers).status_code, 200)
        duplicate = self.client.post("/api/admin/funds", json={"code": " 1001 ", "name": " ABC Fund "}, headers=self.headers)
        self.assertEqual(duplicate.status_code, 409)
        funds = self.client.get("/api/funds").json()
        self.assertEqual(len(funds), 3)
        self.assertTrue(all(fund["created_at"] for fund in funds))
        second_id = next(fund["id"] for fund in funds if fund["name"] == "XYZ Fund")
        self.assertEqual(self.client.put(f"/api/admin/funds/{second_id}", json=first, headers=self.headers).status_code, 409)
        self.assertEqual(self.client.put(f"/api/admin/funds/{second_id}", json=second, headers=self.headers).status_code, 200)
        with self.sessions() as session:
            session.add(main.Fund(code="1001", name="ABC Fund"))
            with self.assertRaises(IntegrityError):
                session.commit()

    def test_bulk_fund_create_is_atomic_and_preserves_shared_codes(self):
        response = self.client.post(
            "/api/admin/funds/bulk",
            json={
                "funds": [
                    {
                        "code": "1001",
                        "name": "ABC Fund",
                        "fund_type": "VC",
                        "process_supported": "ALL",
                    },
                    {
                        "code": "1001",
                        "name": "XYZ Fund",
                        "fund_type": "PE",
                        "process_supported": "FA Ops.",
                    },
                ]
            },
            headers=self.headers,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"created": 2})

        duplicate = self.client.post(
            "/api/admin/funds/bulk",
            json={
                "funds": [
                    {
                        "code": "2001",
                        "name": "New Fund",
                        "fund_type": "VC",
                        "process_supported": "ALL",
                    },
                    {
                        "code": "1001",
                        "name": "ABC Fund",
                        "fund_type": "VC",
                        "process_supported": "ALL",
                    },
                ]
            },
            headers=self.headers,
        )
        self.assertEqual(duplicate.status_code, 409)
        codes = {fund["code"] for fund in self.client.get("/api/funds").json()}
        self.assertEqual(codes, {"1001"})

    def test_bulk_tasks_and_clients_create_atomically(self):
        task_response = self.client.post(
            "/api/admin/tasks/bulk",
            json={
                "tasks": [
                    {"name": "Task One", "process_supported": "ALL"},
                    {"name": "Task Two", "process_supported": "FA Ops."},
                ]
            },
            headers=self.headers,
        )
        self.assertEqual(task_response.status_code, 200)
        self.assertEqual(task_response.json(), {"created": 2})

        duplicate_task = self.client.post(
            "/api/admin/tasks/bulk",
            json={
                "tasks": [
                    {"name": "Task Three", "process_supported": "ALL"},
                    {"name": "Task One", "process_supported": "ALL"},
                ]
            },
            headers=self.headers,
        )
        self.assertEqual(duplicate_task.status_code, 409)
        task_names = {task["name"] for task in self.client.get("/api/tasks").json()}
        self.assertEqual(task_names, {"Task One", "Task Two"})

        client_response = self.client.post(
            "/api/admin/clients/bulk",
            json={"clients": [{"name": "Client One"}, {"name": "Client Two"}]},
            headers=self.headers,
        )
        self.assertEqual(client_response.status_code, 200)
        self.assertEqual(client_response.json(), {"created": 2})

        duplicate_client = self.client.post(
            "/api/admin/clients/bulk",
            json={
                "clients": [
                    {"name": "Client Three"},
                    {"name": "Client One"},
                ]
            },
            headers=self.headers,
        )
        self.assertEqual(duplicate_client.status_code, 409)
        client_names = {
            client["name"] for client in self.client.get("/api/clients").json()
        }
        self.assertEqual(client_names, {"Client One", "Client Two"})

    def test_master_and_user_responses_include_creation_time(self):
        for kind in ("tasks", "clients", "processes", "allocation-groups"):
            self.assertEqual(self.client.post(f"/api/admin/{kind}", json={"name": "Example"}, headers=self.headers).status_code, 200)
            self.assertIsNotNone(self.client.get(f"/api/{kind}").json()[0]["created_at"])
        self.assertIsNotNone(self.client.get("/api/users", headers=self.headers).json()[0]["created_at"])


class FundMigrationTests(unittest.TestCase):
    def test_migration_preserves_funds_and_references_and_is_repeatable(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "legacy.db"
            with closing(sqlite3.connect(path)) as connection, connection:
                connection.executescript("""
                    CREATE TABLE funds (id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL,
                        fund_type TEXT NOT NULL, process_supported TEXT NOT NULL, active BOOLEAN NOT NULL);
                    CREATE UNIQUE INDEX ix_funds_code ON funds(code);
                    CREATE UNIQUE INDEX ix_funds_name ON funds(name);
                    CREATE TABLE entries (id INTEGER PRIMARY KEY, fund_id INTEGER REFERENCES funds(id));
                    INSERT INTO funds VALUES (10, '1001', 'ABC Fund', 'VC', 'ALL', 1);
                    INSERT INTO entries VALUES (20, 10);
                """)
            with patch.object(main, "DATABASE_FILE", path):
                main.migrate_existing_database()
                main.migrate_existing_database()
            with closing(sqlite3.connect(path)) as connection, connection:
                self.assertEqual(connection.execute("SELECT fund_id FROM entries WHERE id=20").fetchone(), (10,))
                self.assertEqual(connection.execute("SELECT code, name, created_at FROM funds WHERE id=10").fetchone(), ("1001", "ABC Fund", None))
                connection.execute("INSERT INTO funds VALUES (11, '1001', 'XYZ Fund', 'VC', 'ALL', 1, NULL)")
                with self.assertRaises(sqlite3.IntegrityError):
                    connection.execute("INSERT INTO funds VALUES (12, '1001', 'ABC Fund', 'VC', 'ALL', 1, NULL)")


if __name__ == "__main__":
    unittest.main()
