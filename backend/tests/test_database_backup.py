import asyncio
import base64
import sqlite3
import tempfile
import unittest
import subprocess
import sys
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.main as main
from app.backup import create_backup, IMAGE_MARKER, _schema_signature, _sql_dump


class DatabaseBackupTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.database = self.directory / "test.db"
        self.engine = create_engine(f"sqlite:///{self.database.as_posix()}", connect_args={"check_same_thread": False})
        main.Base.metadata.create_all(self.engine)
        self.sessions = sessionmaker(bind=self.engine)
        with self.sessions() as session:
            session.add_all([
                main.User(username="admin-test", password="test", name="Admin", role="ADMIN", active=True),
                main.User(username="user-test", password="test", name="User", role="USER", active=True),
            ])
            session.commit()
        self.original_secret = main._auth_secret
        self.patches = [
            patch.object(main, "DATABASE_FILE", self.database),
            patch.object(main, "DATA_DIR", self.directory),
            patch.object(main, "BACKEND_DIR", self.directory),
            patch.object(main, "_auth_generation_file", self.directory / ".auth_generation"),
            patch.object(main, "Local", self.sessions),
        ]
        for item in self.patches:
            item.start()
        main.app.dependency_overrides[main.db] = self.override_db
        self.client = TestClient(main.app)
        self.client.__enter__()
        self.admin = self.login("admin-test")
        self.user = self.login("user-test")

    def login(self, username):
        response = self.client.post("/api/login", json={"username": username, "password": "test"})
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    def override_db(self):
        with self.sessions() as session:
            yield session

    def tearDown(self):
        self.client.__exit__(None, None, None)
        main.app.dependency_overrides.clear()
        for item in reversed(self.patches):
            item.stop()
        main._auth_secret = self.original_secret
        self.engine.dispose()
        self.temp.cleanup()

    def test_only_admin_can_download_or_restore(self):
        for headers, status in (({}, 401), (self.user, 403)):
            self.assertEqual(self.client.get("/api/admin/database/backup", headers=headers).status_code, status)
            self.assertEqual(self.client.post("/api/admin/database/restore", content=b"bad", headers=headers).status_code, status)

    def test_download_restore_and_safety_backup(self):
        response = self.client.get("/api/admin/database/backup", headers=self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertIn(".sqlite", response.headers["content-disposition"])
        self.assertTrue(response.content.startswith(b"SQLite format 3\x00"))
        with self.sessions() as session:
            session.add(main.Task(name="after backup", active=True))
            session.commit()
        response = self.client.post("/api/admin/database/restore", content=response.content, headers=self.admin)
        self.assertEqual(response.status_code, 200, response.text)
        safety = self.directory / "backups" / response.json()["safety_backup"]
        self.assertEqual(safety.suffix, ".sqlite")
        self.assertTrue(safety.is_file())
        with self.sessions() as session:
            self.assertEqual(session.query(main.Task).count(), 0)
        # A safety backup also contains the data that existed just before restore.
        with closing(sqlite3.connect(":memory:")) as restored:
            from app.backup import validate_backup
            candidate = validate_backup(safety.read_bytes(), self.database)
            try:
                candidate.backup(restored)
                self.assertEqual(restored.execute("SELECT name FROM tasks").fetchone()[0], "after backup")
            finally:
                candidate.close()
        self.assertEqual(self.client.get("/api/admin/database/backup", headers=self.admin).status_code, 401)
        self.assertTrue((self.directory / ".auth_generation").is_file())

    def test_invalid_sql_and_schema_are_rejected_without_changing_database(self):
        image = create_backup(self.database)
        with closing(sqlite3.connect(":memory:")) as snapshot:
            snapshot.deserialize(image)
            sql = _sql_dump(snapshot)
        injected = sql + b"DROP TABLE users;\n" + IMAGE_MARKER + base64.b64encode(image) + b"\n"
        self.assertEqual(self.client.post("/api/admin/database/restore", content=injected, headers=self.admin).status_code, 400)
        with closing(sqlite3.connect(self.database)) as connection:
            self.assertEqual(connection.execute("SELECT count(*) FROM users").fetchone()[0], 2)
        other = self.directory / "other.db"
        with closing(sqlite3.connect(other)) as connection:
            connection.execute("CREATE TABLE unrelated (id INTEGER)")
            connection.commit()
        self.assertEqual(self.client.post("/api/admin/database/restore", content=create_backup(other), headers=self.admin).status_code, 400)
        self.assertFalse((self.directory / "backups").exists())

    def test_equivalent_schema_layouts_are_accepted(self):
        with closing(sqlite3.connect(":memory:")) as declared, closing(
            sqlite3.connect(":memory:")
        ) as indexed:
            declared.execute(
                "CREATE TABLE funds (id INTEGER PRIMARY KEY, code TEXT NOT NULL, "
                "name TEXT NOT NULL, UNIQUE (code, name))"
            )
            indexed.execute(
                "CREATE TABLE funds (name TEXT NOT NULL, id INTEGER PRIMARY KEY, "
                "code TEXT NOT NULL)"
            )
            indexed.execute(
                "CREATE UNIQUE INDEX named_fund_pair ON funds (code, name)"
            )
            self.assertEqual(
                _schema_signature(declared),
                _schema_signature(indexed),
            )
            indexed.execute("DROP INDEX named_fund_pair")
            self.assertNotEqual(
                _schema_signature(declared),
                _schema_signature(indexed),
            )

    def test_safety_backup_failure_does_not_replace_data_or_invalidate_login(self):
        backup = create_backup(self.database)
        with self.sessions() as session:
            session.add(main.Task(name="still here", active=True))
            session.commit()
        with patch("app.backup.create_backup", side_effect=OSError("disk full")):
            with self.assertLogs("app.main", level="ERROR"):
                response = self.client.post("/api/admin/database/restore", content=backup, headers=self.admin)
        self.assertEqual(response.status_code, 500)
        with self.sessions() as session:
            self.assertEqual(session.query(main.Task).one().name, "still here")
        self.assertEqual(self.client.get("/api/admin/database/backup", headers=self.admin).status_code, 200)

    def test_oversized_upload_is_rejected(self):
        with patch.object(main, "MAX_BACKUP_BYTES", 4):
            response = self.client.post("/api/admin/database/restore", content=b"12345", headers=self.admin)
        self.assertEqual(response.status_code, 413)

    def test_sqlite_backup_opens_as_database_file(self):
        with self.sessions() as session:
            session.add(main.Task(name="contains\x00null", active=True))
            session.commit()
        backup = create_backup(self.database)
        with closing(sqlite3.connect(":memory:")) as connection:
            connection.deserialize(backup)
            self.assertEqual(connection.execute("SELECT count(*) FROM users").fetchone()[0], 2)
            self.assertEqual(connection.execute("SELECT name FROM tasks").fetchone()[0], "contains\x00null")

    def test_previous_sql_backup_format_remains_importable(self):
        image = create_backup(self.database)
        with closing(sqlite3.connect(":memory:")) as snapshot:
            snapshot.deserialize(image)
            legacy = _sql_dump(snapshot) + IMAGE_MARKER + base64.b64encode(image) + b"\n"
        response = self.client.post("/api/admin/database/restore", content=legacy, headers=self.admin)
        self.assertEqual(response.status_code, 200, response.text)

    def test_offline_restore_command(self):
        backup = self.directory / "download.sqlite"
        backup.write_bytes(create_backup(self.database))
        with self.sessions() as session:
            session.add(main.Task(name="later", active=True))
            session.commit()
        result = subprocess.run(
            [sys.executable, "-m", "app.backup", str(backup), "--database", str(self.database), "--confirm-replace"],
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        with self.sessions() as session:
            self.assertEqual(session.query(main.Task).count(), 0)
        self.assertEqual(len(list((self.directory / "backups").glob("safety-*.sqlite"))), 1)


class DatabaseGateTests(unittest.IsolatedAsyncioTestCase):
    async def test_restore_waits_for_existing_requests_and_blocks_new_ones(self):
        gate = main.DatabaseRequestGate()
        entered = asyncio.Event()
        release = asyncio.Event()
        writer_entered = asyncio.Event()
        writer_release = asyncio.Event()
        new_entered = asyncio.Event()

        async def first_request():
            async with gate.request():
                entered.set()
                await release.wait()

        async def restore():
            async with gate.exclusive():
                writer_entered.set()
                await writer_release.wait()

        async def new_request():
            async with gate.request():
                new_entered.set()

        first = asyncio.create_task(first_request())
        await entered.wait()
        writer = asyncio.create_task(restore())
        await asyncio.sleep(0)
        second = asyncio.create_task(new_request())
        await asyncio.sleep(0)
        self.assertFalse(writer_entered.is_set())
        self.assertFalse(new_entered.is_set())
        release.set()
        await writer_entered.wait()
        self.assertFalse(new_entered.is_set())
        writer_release.set()
        await asyncio.gather(first, writer, second)
        self.assertTrue(new_entered.is_set())
