import base64
import binascii
import argparse
import math
import os
import secrets
import sqlite3
import sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


MAX_BACKUP_BYTES = 128 * 1024 * 1024
IMAGE_MARKER = b"\n-- TIMESHEET SQLITE IMAGE (base64): "


class InvalidBackup(ValueError):
    pass


def _schema(connection):
    return connection.execute(
        "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name"
    ).fetchall()


def _sql_dump(connection):
    def quote(value):
        if value is None:
            return "NULL"
        if isinstance(value, bytes):
            return "X'" + value.hex() + "'"
        if isinstance(value, str):
            if "\x00" in value:
                return "CAST(X'" + value.encode("utf-8").hex() + "' AS TEXT)"
            return "'" + value.replace("'", "''") + "'"
        if isinstance(value, float) and math.isinf(value):
            return "-9e999" if value < 0 else "9e999"
        return str(value)

    connection.create_function("quote", 1, quote)
    return ("\n".join(connection.iterdump()) + "\n").encode("utf-8")


def _require_serialization():
    if not hasattr(sqlite3.Connection, "serialize") or not hasattr(sqlite3.Connection, "deserialize"):
        raise RuntimeError("SQLite serialization support is required for database backups.")


def create_backup(database_file):
    _require_serialization()
    with closing(sqlite3.connect(f"{Path(database_file).resolve().as_uri()}?mode=ro", uri=True)) as source:
        with closing(sqlite3.connect(":memory:")) as snapshot:
            source.backup(snapshot)
            snapshot.execute("VACUUM")
            if snapshot.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("Database failed its integrity check.")
            if snapshot.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("Database contains invalid references.")
            backup = snapshot.serialize()
    if len(backup) > MAX_BACKUP_BYTES:
        raise ValueError("Database backup exceeds the 128 MB limit.")
    return backup


def validate_backup(content, database_file):
    _require_serialization()
    if len(content) > MAX_BACKUP_BYTES:
        raise InvalidBackup("Backup exceeds the 128 MB limit.")
    valid = False
    try:
        candidate = sqlite3.connect(":memory:")
        try:
            sql = None
            if content.startswith(b"SQLite format 3\x00"):
                candidate.deserialize(content)
            else:
                sql, marker, encoded = content.partition(IMAGE_MARKER)
                if not marker or not encoded.endswith(b"\n"):
                    raise InvalidBackup("Select a valid SQLite backup or a previous Timesheet SQL backup.")
                image = base64.b64decode(encoded[:-1], validate=True)
                candidate.deserialize(image)
            candidate.execute("PRAGMA trusted_schema=OFF")
            with closing(sqlite3.connect(f"{Path(database_file).resolve().as_uri()}?mode=ro", uri=True)) as current:
                if _schema(candidate) != _schema(current):
                    raise InvalidBackup("Backup database structure does not match this installation.")
            if candidate.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise InvalidBackup("Backup database failed its integrity check.")
            if candidate.execute("PRAGMA foreign_key_check").fetchone():
                raise InvalidBackup("Backup contains invalid references.")
            if sql is not None and _sql_dump(candidate) != sql:
                raise InvalidBackup("Backup SQL does not match its database image.")
            valid = True
            return candidate
        finally:
            if not valid:
                candidate.close()
    except (binascii.Error, ValueError, sqlite3.Error, UnicodeError) as exc:
        if isinstance(exc, InvalidBackup):
            raise
        raise InvalidBackup("Backup is damaged or invalid.") from exc


def restore_backup(content, database_file, safety_directory, before_restore):
    with closing(validate_backup(content, database_file)) as candidate:
        safety = create_backup(database_file)
        directory = Path(safety_directory)
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        name = f"safety-{datetime.now(timezone.utc):%Y%m%dT%H%M%S%fZ}.sqlite"
        path = directory / name
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
            file.write(safety)
            file.flush()
            os.fsync(file.fileno())
        before_restore()
        with closing(sqlite3.connect(database_file, timeout=30)) as destination:
            candidate.backup(destination)
        return name


def rotate_auth_generation(path):
    path = Path(path)
    generation = secrets.token_bytes(32)
    temporary = path.with_name(f"{path.name}.{secrets.token_hex(8)}.tmp")
    try:
        with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
            file.write(generation)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, path)
    finally:
        if temporary.exists():
            temporary.unlink()
    return generation


def main():
    parser = argparse.ArgumentParser(description="Restore a Timesheet backup while the website is stopped.")
    parser.add_argument("backup", type=Path)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--confirm-replace", action="store_true", required=True)
    args = parser.parse_args()
    try:
        if not args.database.is_file():
            raise ValueError("The existing database file was not found.")
        if args.backup.stat().st_size > MAX_BACKUP_BYTES:
            raise ValueError("Backup exceeds the 128 MB limit.")
        safety = restore_backup(
            args.backup.read_bytes(),
            args.database,
            args.database.parent / "backups",
            lambda: rotate_auth_generation(args.database.parent / ".auth_generation"),
        )
    except (OSError, sqlite3.Error, ValueError, RuntimeError) as exc:
        print(f"Restore failed: {exc}", file=sys.stderr)
        return 1
    print(f"Database restored. Safety backup: {safety}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
