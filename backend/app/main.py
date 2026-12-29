from fastapi import FastAPI, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import sqlite3
import base64
import binascii
import hashlib
import hmac
import os
from pathlib import Path
import secrets
from sqlalchemy import (
    create_engine,
    Column,
    Integer,
    String,
    Float,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    UniqueConstraint,
    func,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import (
    declarative_base,
    sessionmaker,
    Session,
    joinedload,
    relationship,
)
from datetime import date, datetime, timedelta, timezone
from calendar import monthrange
from io import BytesIO
from collections import defaultdict
import re
import time
import asyncio
import logging
from contextlib import asynccontextmanager
from starlette.concurrency import run_in_threadpool

from .backup import MAX_BACKUP_BYTES, InvalidBackup, create_backup, restore_backup, rotate_auth_generation

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.chart.series import SeriesLabel
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.utils import get_column_letter

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATABASE_FILE = Path(
    os.getenv("TIMESHEET_DATABASE_FILE", str(BACKEND_DIR / "timesheet_poc.db"))
).expanduser().resolve()
DATA_DIR = DATABASE_FILE.parent
DB = f"sqlite:///{DATABASE_FILE.as_posix()}"
DAILY_CAPACITY_HOURS = 8
HALF_DAY_CAPACITY_HOURS = DAILY_CAPACITY_HOURS / 2
MAX_WORK_HOURS_PER_DAY = 24
engine = create_engine(DB, connect_args={"check_same_thread": False})
Local = sessionmaker(bind=engine)
Base = declarative_base()


def utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def migrate_existing_database():
    connection = sqlite3.connect(DATABASE_FILE)
    try:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            "CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY)"
        )
        tables = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            )
        }

        fund_columns = (
            {row[1] for row in connection.execute("PRAGMA table_info(funds)")}
            if "funds" in tables
            else set()
        )
        if "fund_type" not in fund_columns:
            if "funds" in tables:
                connection.execute(
                    "ALTER TABLE funds ADD COLUMN fund_type VARCHAR NOT NULL DEFAULT 'GENERAL'"
                )
        if "process_supported" not in fund_columns:
            if "funds" in tables:
                connection.execute(
                    "ALTER TABLE funds ADD COLUMN process_supported VARCHAR NOT NULL DEFAULT 'ALL'"
                )

        if "funds" in tables:
            has_pair_index = False
            for _, index_name, unique, origin, _ in connection.execute(
                "PRAGMA index_list(funds)"
            ).fetchall():
                columns = [
                    row[2]
                    for row in connection.execute(
                        "SELECT * FROM pragma_index_info(?)", (index_name,)
                    )
                ]
                if unique and columns in (["code"], ["name"]):
                    if origin != "c":
                        raise RuntimeError(
                            "Cannot migrate an inline unique fund constraint automatically."
                        )
                    quoted_name = index_name.replace('"', '""')
                    connection.execute(f'DROP INDEX "{quoted_name}"')
                elif unique and columns == ["code", "name"]:
                    has_pair_index = True
            if not has_pair_index:
                connection.execute(
                    "CREATE UNIQUE INDEX uq_funds_code_name ON funds (code, name)"
                )
            connection.execute("CREATE INDEX IF NOT EXISTS ix_funds_code ON funds (code)")
            connection.execute("CREATE INDEX IF NOT EXISTS ix_funds_name ON funds (name)")

        for table in ("users", "funds", "tasks", "clients", "processes", "allocation_groups"):
            if table in tables:
                columns = {row[1] for row in connection.execute(f"PRAGMA table_info({table})")}
                if "created_at" not in columns:
                    connection.execute(f"ALTER TABLE {table} ADD COLUMN created_at DATETIME")

        entry_columns = (
            {row[1] for row in connection.execute("PRAGMA table_info(entries)")}
            if "entries" in tables
            else set()
        )
        user_columns = (
            {row[1] for row in connection.execute("PRAGMA table_info(users)")}
            if "users" in tables
            else set()
        )
        if "daily_capacity" not in user_columns and "users" in tables:
            connection.execute(
                "ALTER TABLE users ADD COLUMN daily_capacity FLOAT NOT NULL DEFAULT 8.0"
            )
        if "manager_id" not in user_columns and "users" in tables:
            connection.execute(
                "ALTER TABLE users ADD COLUMN manager_id INTEGER REFERENCES users(id)"
            )
        if "users" in tables:
            migration_name = "eight-hour-workday"
            migration_applied = connection.execute(
                "SELECT 1 FROM app_migrations WHERE name = ?",
                (migration_name,),
            ).fetchone()
            if migration_applied is None:
                connection.execute(
                    "UPDATE users SET daily_capacity = ? WHERE daily_capacity = 7.0",
                    (DAILY_CAPACITY_HOURS,),
                )
                if "leaves" in tables:
                    connection.execute(
                        "UPDATE leaves SET hours = ? WHERE hours = 7.0",
                        (DAILY_CAPACITY_HOURS,),
                    )
                    connection.execute(
                        "UPDATE leaves SET hours = ? WHERE hours = 3.5",
                        (HALF_DAY_CAPACITY_HOURS,),
                    )
                connection.execute(
                    "INSERT INTO app_migrations (name) VALUES (?)",
                    (migration_name,),
                )
        if "allocation_group_id" not in entry_columns:
            if "entries" in tables:
                connection.execute(
                    "ALTER TABLE entries ADD COLUMN allocation_group_id INTEGER"
                )
        if "client_id" not in entry_columns:
            if "entries" in tables:
                connection.execute("ALTER TABLE entries ADD COLUMN client_id INTEGER")
        if "process_supported" not in entry_columns and "entries" in tables:
            connection.execute(
                "ALTER TABLE entries ADD COLUMN process_supported VARCHAR NOT NULL DEFAULT 'ALL'"
            )
        connection.commit()
    finally:
        connection.close()


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    username = Column(String, unique=True)
    password = Column(String)
    name = Column(String)
    role = Column(String)
    process = Column(String)
    daily_capacity = Column(
        Float,
        nullable=False,
        default=DAILY_CAPACITY_HOURS,
    )
    active = Column(Boolean, default=True)
    manager_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=utc_now)
    manager = relationship("User", remote_side=[id], foreign_keys=[manager_id])


class Fund(Base):
    __tablename__ = "funds"
    __table_args__ = (UniqueConstraint("code", "name", name="uq_funds_code_name"),)

    id = Column(Integer, primary_key=True)

    code = Column(
        String,
        index=True,
        nullable=False,
    )

    name = Column(
        String,
        index=True,
        nullable=False,
    )

    fund_type = Column(
        String,
        nullable=False,
        default="GENERAL",
    )

    process_supported = Column(
        String,
        nullable=False,
        default="ALL",
    )

    active = Column(
        Boolean,
        default=True,
        nullable=False,
    )
    created_at = Column(DateTime, default=utc_now)


class Task(Base):
    __tablename__ = "tasks"

    id = Column(
        Integer,
        primary_key=True,
    )

    name = Column(
        String,
        unique=True,
        nullable=False,
        index=True,
    )

    process_supported = Column(
        String,
        nullable=False,
        default="ALL",
    )

    active = Column(
        Boolean,
        nullable=False,
        default=True,
    )
    created_at = Column(DateTime, default=utc_now)


class Client(Base):
    __tablename__ = "clients"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utc_now)


class ProcessMaster(Base):
    __tablename__ = "processes"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utc_now)


class AllocationGroup(Base):
    __tablename__ = "allocation_groups"

    id = Column(Integer, primary_key=True)

    name = Column(
        String,
        unique=True,
        nullable=False,
    )

    process_supported = Column(
        String,
        nullable=False,
        default="ALL",
    )

    active = Column(
        Boolean,
        default=True,
        nullable=False,
    )
    created_at = Column(DateTime, default=utc_now)


class Entry(Base):
    __tablename__ = "entries"

    id = Column(Integer, primary_key=True)

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=False,
        index=True,
    )

    work_date = Column(
        Date,
        nullable=False,
        index=True,
    )

    total_hrs = Column(
        Float,
        nullable=False,
    )

    work_type = Column(
        String,
        nullable=False,
    )

    fund_id = Column(
        Integer,
        ForeignKey("funds.id"),
        nullable=True,
    )

    allocation_group_id = Column(
        Integer,
        ForeignKey("allocation_groups.id"),
        nullable=True,
    )

    task_id = Column(
        Integer,
        ForeignKey("tasks.id"),
        nullable=False,
    )

    client_id = Column(
        Integer,
        ForeignKey("clients.id"),
        nullable=True,
    )

    comments = Column(
        String,
        default="",
    )

    process_supported = Column(
        String,
        nullable=False,
    )

    user = relationship("User")
    fund = relationship("Fund")
    allocation_group = relationship("AllocationGroup")
    task = relationship("Task")
    client = relationship("Client")


class Leave(Base):
    __tablename__ = "leaves"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    leave_date = Column(Date, nullable=False, index=True)
    hours = Column(Float, nullable=False)
    user = relationship("User")


migrate_existing_database()
Base.metadata.create_all(engine)


def db():
    s = Local()
    try:
        yield s
    finally:
        s.close()


get_db = db

ACCESS_TOKEN_TTL_SECONDS = 12 * 60 * 60
_configured_auth_secret = os.getenv("TIMESHEET_AUTH_SECRET")
_base_auth_secret = (
    _configured_auth_secret.encode("utf-8")
    if _configured_auth_secret
    else secrets.token_bytes(32)
)
_auth_generation_file = DATA_DIR / ".auth_generation"
_auth_generation = (
    _auth_generation_file.read_bytes() if _auth_generation_file.exists() else b""
)
_auth_secret = hmac.new(_base_auth_secret, _auth_generation, hashlib.sha256).digest() if _auth_generation else _base_auth_secret
_bearer_scheme = HTTPBearer(auto_error=False)


def invalidate_access_tokens():
    global _auth_secret
    generation = rotate_auth_generation(_auth_generation_file)
    _auth_secret = hmac.new(_base_auth_secret, generation, hashlib.sha256).digest()


def _b64url_encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def create_access_token(user_id: int) -> str:
    expires_at = int(time.time()) + ACCESS_TOKEN_TTL_SECONDS
    payload = _b64url_encode(f"{user_id}:{expires_at}".encode("ascii"))
    signature = hmac.new(
        _auth_secret,
        payload.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload}.{_b64url_encode(signature)}"


def access_token_user_id(token: str) -> int | None:
    try:
        payload_part, signature_part = token.split(".", 1)
        signature = _b64url_decode(signature_part)
        expected_signature = hmac.new(
            _auth_secret,
            payload_part.encode("ascii"),
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(signature, expected_signature):
            return None
        user_id_text, expires_text = _b64url_decode(payload_part).decode(
            "ascii"
        ).split(":", 1)
        user_id = int(user_id_text)
        expires_at = int(expires_text)
    except (ValueError, UnicodeError, binascii.Error):
        return None

    if user_id < 1 or expires_at <= int(time.time()):
        return None
    return user_id


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    s: Session = Depends(db),
) -> User:
    unauthorized = HTTPException(
        status_code=401,
        detail="Authentication required.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise unauthorized

    user_id = access_token_user_id(credentials.credentials)
    user = s.get(User, user_id) if user_id is not None else None
    if user is None or not user.active:
        raise unauthorized
    return user


class Login(BaseModel):
    username: str
    password: str


class UserCreate(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1)
    name: str = Field(min_length=1)
    role: str = "USER"
    process: str = Field(min_length=1)
    daily_capacity: float = Field(
        default=DAILY_CAPACITY_HOURS,
        gt=0,
        le=DAILY_CAPACITY_HOURS,
    )
    active: bool = True
    manager_id: int | None = None


class UserUpdate(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1)
    role: str
    process: str = Field(min_length=1)
    daily_capacity: float = Field(gt=0, le=DAILY_CAPACITY_HOURS)
    active: bool
    password: str | None = None
    manager_id: int | None = None


class FundIn(BaseModel):
    code: str
    name: str
    fund_type: str
    process_supported: str
    active: bool = True


class BulkFundsIn(BaseModel):
    funds: list[FundIn] = Field(min_length=1)


class TaskIn(BaseModel):
    name: str
    process_supported: str = "ALL"
    active: bool = True


class ClientIn(BaseModel):
    name: str
    active: bool = True


class BulkTasksIn(BaseModel):
    tasks: list[TaskIn] = Field(min_length=1)


class BulkClientsIn(BaseModel):
    clients: list[ClientIn] = Field(min_length=1)


class ProcessIn(BaseModel):
    name: str
    active: bool = True


class AllocationGroupIn(BaseModel):
    name: str
    process_supported: str = "ALL"
    active: bool = True


class EntryIn(BaseModel):
    user_id: int
    work_date: date

    total_hrs: float = Field(
        gt=0,
        le=MAX_WORK_HOURS_PER_DAY,
    )

    work_type: str

    fund_id: int | None = None
    allocation_group_id: int | None = None

    task_id: int
    client_id: int | None = None

    comments: str = ""
    process_supported: str


class BulkEntryIn(BaseModel):
    entries: list[EntryIn] = Field(min_length=1)


class LeaveIn(BaseModel):
    user_id: int
    leave_date: date
    hours: float = Field(gt=0, le=DAILY_CAPACITY_HOURS)


class MasterIn(BaseModel):
    name: str
    code: str = ""
    fund_type: str = "GENERAL"
    process_supported: str = "ALL"
    active: bool = True


class DatabaseRequestGate:
    def __init__(self):
        self.condition = asyncio.Condition()
        self.writer = asyncio.Lock()
        self.active = 0
        self.restoring = False

    @asynccontextmanager
    async def request(self):
        async with self.condition:
            await self.condition.wait_for(lambda: not self.restoring)
            self.active += 1
        try:
            yield
        finally:
            async with self.condition:
                self.active -= 1
                self.condition.notify_all()

    @asynccontextmanager
    async def exclusive(self):
        async with self.writer:
            async with self.condition:
                self.restoring = True
            try:
                async with self.condition:
                    await self.condition.wait_for(lambda: self.active == 0)
                yield
            finally:
                async with self.condition:
                    self.restoring = False
                    self.condition.notify_all()


database_gate = DatabaseRequestGate()


class DatabaseGateMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or (
            scope["path"] == "/api/admin/database/restore" and scope["method"] == "POST"
        ):
            await self.app(scope, receive, send)
            return
        async with database_gate.request():
            await self.app(scope, receive, send)


app = FastAPI(title="Timesheet POC v2")
app.add_middleware(DatabaseGateMiddleware)
cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "TIMESHEET_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:5174,http://127.0.0.1:5174",
    ).split(",")
    if origin.strip()
]
if not cors_origins:
    raise ValueError("TIMESHEET_CORS_ORIGINS must contain at least one origin.")
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
    allow_credentials=False,
)


def fund_to_dict(fund: Fund):
    return {
        "id": fund.id,
        "code": fund.code,
        "name": fund.name,
        "fund_type": fund.fund_type,
        "process_supported": fund.process_supported,
        "active": fund.active,
        "created_at": fund.created_at,
    }


def entry_to_dict(entry: Entry):
    if entry.fund:
        allocation_name = entry.fund.name
        fund_code = entry.fund.code
    elif entry.allocation_group:
        allocation_name = entry.allocation_group.name
        fund_code = "-"
    else:
        allocation_name = "General"
        fund_code = "-"

    return {
        "id": entry.id,
        "user_id": entry.user_id,
        "employee": entry.user.name,
        "work_date": str(entry.work_date),
        "total_hrs": entry.total_hrs,
        "work_type": entry.work_type,
        "fund_id": entry.fund_id,
        "allocation_group_id": entry.allocation_group_id,
        "fund": allocation_name,
        "fund_code": fund_code,
        "task_id": entry.task_id,
        "task": entry.task.name,
        "client_id": entry.client_id,
        "client_name": (entry.client.name if entry.client else ""),
        "comments": entry.comments or "",
        "process_supported": entry.process_supported,
    }


def seed():
    session = Local()

    try:
        # -------------------------------------------------
        # Processes
        # -------------------------------------------------

        processes = [
            "FRG",
            "FA Ops.",
            "FA Treasury",
        ]

        for process_name in processes:
            existing_process = (
                session.query(ProcessMaster)
                .filter(ProcessMaster.name == process_name)
                .first()
            )

            if existing_process is None:
                session.add(
                    ProcessMaster(
                        name=process_name,
                        active=True,
                    )
                )

        session.commit()

        # -------------------------------------------------
        # Clients
        # -------------------------------------------------

        clients = [
            "Nicholas Teresi",
            "Emily Wiesler",
            "Evan Hererra",
            "Gokhan Batut",
            "Kieran Schaney",
            "Megan McClellan",
        ]

        for client_name in clients:
            existing_client = (
                session.query(Client).filter(Client.name == client_name).first()
            )

            if existing_client is None:
                session.add(
                    Client(
                        name=client_name,
                        active=True,
                    )
                )

        session.commit()

        # -------------------------------------------------
        # Allocation groups
        # -------------------------------------------------

        allocation_groups = [
            {
                "name": "Allocate to All Funds",
                "process_supported": "ALL",
            },
            {
                "name": ("Allocated to all cash flow Funds"),
                "process_supported": "FA Ops.",
            },
            {
                "name": ("Allocated to all NAV " "Discrepancy task Funds"),
                "process_supported": "FA Ops.",
            },
            {
                "name": "Allocate to AP Funds",
                "process_supported": "FA Treasury",
            },
        ]

        for group_data in allocation_groups:
            existing_group = (
                session.query(AllocationGroup)
                .filter(AllocationGroup.name == group_data["name"])
                .first()
            )

            if existing_group is None:
                session.add(
                    AllocationGroup(
                        name=group_data["name"],
                        process_supported=(group_data["process_supported"]),
                        active=True,
                    )
                )

        session.commit()

        # -------------------------------------------------
        # Users
        # -------------------------------------------------

        users = [
            {
                "username": "manjula",
                "password": "demo123",
                "name": "Manjula",
                "role": "USER",
                "process": "FA Ops.",
            },
            {
                "username": "manager",
                "password": "demo123",
                "name": "Demo Manager",
                "role": "MANAGER",
                "process": "ALL",
            },
            {
                "username": "admin",
                "password": "demo123",
                "name": "Demo Admin",
                "role": "ADMIN",
                "process": "ALL",
            },
            {
                "username": "yogi",
                "password": "demo123",
                "name": "Yogi",
                "role": "USER",
                "process": "FRG",
            },
            {
                "username": "govind",
                "password": "demo123",
                "name": "Govind",
                "role": "USER",
                "process": "FRG",
            },
            {
                "username": "chinmay",
                "password": "demo123",
                "name": "Chinmay",
                "role": "USER",
                "process": "FRG",
            },
        ]

        for user_data in users:
            existing_user = (
                session.query(User)
                .filter(User.username == user_data["username"])
                .first()
            )

            if existing_user is None:
                session.add(
                    User(
                        username=(user_data["username"]),
                        password=(user_data["password"]),
                        name=user_data["name"],
                        role=user_data["role"],
                        process=(user_data["process"]),
                        active=True,
                    )
                )

        session.commit()

        demo_user = (
            session.query(User)
            .filter(User.username == "manjula")
            .first()
        )
        demo_manager = (
            session.query(User)
            .filter(
                User.username == "manager",
                User.role == "MANAGER",
                User.active.is_(True),
            )
            .first()
        )
        if (
            demo_user is not None
            and demo_user.role == "USER"
            and demo_user.manager_id is None
            and demo_manager is not None
        ):
            demo_user.manager_id = demo_manager.id
            session.commit()

        # -------------------------------------------------
        # Real funds only
        # -------------------------------------------------

        funds = [
            {
                "code": "50493",
                "name": ("StepStone VC Micro Growth " "Equity Partners V -FA"),
                "fund_type": "VC",
                "process_supported": "FRG",
            },
            {
                "code": "43921",
                "name": ("StepStone HCSCMPTEPP Fund, " "L.P. - Series C -FA"),
                "fund_type": "PE",
                "process_supported": "FRG",
            },
            {
                "code": "43872",
                "name": ("RE International Partnership " "Fund I, LP -FA"),
                "fund_type": "RE",
                "process_supported": "FRG",
            },
            {
                "code": "44153",
                "name": (
                    "StepStone Infrastructure "
                    "Co-Investment Partners 2022, "
                    "L.P. -FA"
                ),
                "fund_type": "INFRA",
                "process_supported": "FRG",
            },
        ]

        for fund_data in funds:
            existing_fund = (
                session.query(Fund)
                .filter(
                    (Fund.code == fund_data["code"])
                    | (Fund.name == fund_data["name"])
                )
                .first()
            )

            if existing_fund is None:
                session.add(
                    Fund(
                        code=fund_data["code"],
                        name=fund_data["name"],
                        fund_type=(fund_data["fund_type"]),
                        process_supported=(fund_data["process_supported"]),
                        active=True,
                    )
                )

        session.commit()

        # -------------------------------------------------
        # Tasks
        # -------------------------------------------------

        tasks = [
            "Cash flow breaks review",
            "NAV Discrepancy Task",
            ("Client call - Training/ " "Catch-up/ SSG Team Meeting"),
            "Ad-Hoc Projects",
            "Financial Statement",
            "Management Fees",
            "Emails/Queries - Mail Box Management",
            "ILPAs",
            "CABs",
            "Contact sheet",
        ]

        for task_name in tasks:
            existing_task = session.query(Task).filter(Task.name == task_name).first()

            if existing_task is None:
                session.add(
                    Task(
                        name=task_name,
                        process_supported="ALL",
                        active=True,
                    )
                )

        session.commit()

    except Exception:
        session.rollback()
        raise

    finally:
        session.close()


seed()


def ud(x):
    return {
        "id": x.id,
        "username": x.username,
        "name": x.name,
        "role": x.role,
        "process": x.process,
        "daily_capacity": x.daily_capacity,
        "active": x.active,
        "manager_id": x.manager_id,
        "created_at": x.created_at,
    }


def ed(x):
    return {
        "id": x.id,
        "user_id": x.user_id,
        "employee": x.user.name,
        "work_date": str(x.work_date),
        "total_hrs": x.total_hrs,
        "work_type": x.work_type,
        "fund_id": x.fund_id,
        "fund": x.fund_text,
        "fund_code": x.fund.code if x.fund else "-",
        "task_id": x.task_id,
        "task": x.task.name,
        "client_name": x.client_name,
        "comments": x.comments,
        "process_supported": x.process_supported,
    }


def visible_employees(
    session: Session,
    current_user: User,
    active_only: bool = True,
) -> list[User]:
    query = session.query(User).filter(User.role == "USER")
    if current_user.role == "USER":
        query = query.filter(User.id == current_user.id)
    elif current_user.role == "MANAGER":
        query = query.filter(
            User.manager_id == current_user.id,
            User.active.is_(True),
        )
    elif current_user.role == "ADMIN":
        if active_only:
            query = query.filter(User.active.is_(True))
    else:
        raise HTTPException(403, "This account cannot view employee records.")
    return query.order_by(User.name).all()


def require_employee_access(
    employee_id: int,
    session: Session,
    current_user: User,
    active_only: bool = False,
) -> None:
    allowed_ids = {
        employee.id
        for employee in visible_employees(
            session,
            current_user,
            active_only=active_only,
        )
    }
    if employee_id not in allowed_ids:
        raise HTTPException(403, "You cannot access this employee's records.")


def validate_manager_assignment(
    manager_id: int | None,
    role: str,
    session: Session,
    user_id: int | None = None,
) -> None:
    if manager_id is None:
        return
    if role != "USER":
        raise HTTPException(400, "Only USER accounts can be assigned a manager.")
    if manager_id == user_id:
        raise HTTPException(400, "A user cannot be assigned as their own manager.")
    manager = session.query(User).filter(
        User.id == manager_id,
        User.role == "MANAGER",
        User.active.is_(True),
    ).first()
    if manager is None:
        raise HTTPException(400, "Select an active MANAGER account.")


def require_admin_role(current_user: User) -> None:
    if current_user.role != "ADMIN":
        raise HTTPException(403, "Administrator access is required.")


@app.get("/api/admin/database/backup")
def download_database_backup(current_user: User = Depends(get_current_user)):
    require_admin_role(current_user)
    try:
        content = create_backup(DATABASE_FILE)
    except (OSError, sqlite3.Error, ValueError, RuntimeError):
        logging.getLogger(__name__).exception("Database backup failed")
        raise HTTPException(500, "Database backup failed. Check the server logs.")
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    return Response(
        content,
        media_type="application/vnd.sqlite3",
        headers={
            "Content-Disposition": f'attachment; filename="timesheet-{timestamp}.sqlite"',
            "Cache-Control": "no-store",
        },
    )


@app.post("/api/admin/database/restore")
async def restore_database_backup(
    request: Request,
    current_user: User = Depends(get_current_user),
    credentials: HTTPAuthorizationCredentials = Depends(_bearer_scheme),
):
    require_admin_role(current_user)
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_BACKUP_BYTES:
            raise HTTPException(413, "Backup exceeds the 128 MB limit.")
        content.extend(chunk)
    async with database_gate.exclusive():
        # A previous restore may have changed users or invalidated this token.
        with Local() as session:
            user_id = access_token_user_id(credentials.credentials)
            admin = session.get(User, user_id) if user_id is not None else None
            if admin is None or not admin.active:
                raise HTTPException(401, "Authentication required.")
            require_admin_role(admin)
        try:
            operation = asyncio.create_task(run_in_threadpool(
                restore_backup, bytes(content), DATABASE_FILE,
                DATA_DIR / "backups", invalidate_access_tokens,
            ))
            try:
                safety_name = await asyncio.shield(operation)
            except asyncio.CancelledError:
                await operation
                raise
        except InvalidBackup as exc:
            raise HTTPException(400, str(exc)) from exc
        except (OSError, sqlite3.Error, ValueError, RuntimeError):
            logging.getLogger(__name__).exception("Database restore failed")
            raise HTTPException(500, "Database restore failed. Check the server logs.")
    return {"message": "Database restored. Sign in again.", "safety_backup": safety_name}


@app.post("/api/login")
def login(v: Login, s: Session = Depends(db)):
    u = (
        s.query(User)
        .filter_by(username=v.username, password=v.password, active=True)
        .first()
    )
    if not u:
        raise HTTPException(401, "Invalid username or password")
    return {
        "access_token": create_access_token(u.id),
        "token_type": "bearer",
        "user": ud(u),
    }


@app.get("/api/users")
def users(
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "ADMIN":
        query = s.query(User)
    elif current_user.role == "MANAGER":
        query = s.query(User).filter(
            User.role == "USER",
            User.manager_id == current_user.id,
            User.active.is_(True),
        )
    else:
        query = s.query(User).filter(User.id == current_user.id)
    return [ud(user) for user in query.order_by(User.name).all()]


def validate_user_process(process: str, role: str, session: Session):
    if process == "ALL" and role in {"MANAGER", "ADMIN"}:
        return
    active_process = (
        session.query(ProcessMaster)
        .filter(
            ProcessMaster.name == process,
            ProcessMaster.active.is_(True),
        )
        .first()
    )
    if active_process is None:
        raise HTTPException(400, "Select an active process.")


@app.post("/api/users", status_code=201)
def create_user(
    payload: UserCreate,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    username = payload.username.strip()
    name = payload.name.strip()
    process = payload.process.strip()
    role = payload.role.strip().upper()
    if role not in {"USER", "MANAGER", "ADMIN"}:
        raise HTTPException(400, "Select a valid user role.")
    if not username or not name or not process or not payload.password:
        raise HTTPException(400, "Username, name, password, and process are required.")
    if s.query(User).filter(User.username == username).first():
        raise HTTPException(409, "That username already exists.")
    validate_user_process(process, role, s)
    validate_manager_assignment(payload.manager_id, role, s)

    user = User(
        username=username,
        password=payload.password,
        name=name,
        role=role,
        process=process,
        daily_capacity=payload.daily_capacity,
        active=payload.active,
        manager_id=payload.manager_id,
    )
    s.add(user)
    s.commit()
    s.refresh(user)
    return ud(user)


@app.put("/api/users/{user_id}")
def update_user(
    user_id: int,
    payload: UserUpdate,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    user = s.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found.")

    username = payload.username.strip()
    name = payload.name.strip()
    process = payload.process.strip()
    role = payload.role.strip().upper()
    if role not in {"USER", "MANAGER", "ADMIN"}:
        raise HTTPException(400, "Select a valid user role.")
    if not username or not name or not process:
        raise HTTPException(400, "Username, name, and process are required.")
    duplicate = (
        s.query(User)
        .filter(User.username == username, User.id != user_id)
        .first()
    )
    if duplicate:
        raise HTTPException(409, "That username already exists.")
    if payload.password == "":
        raise HTTPException(400, "Password cannot be empty.")
    validate_user_process(process, role, s)
    if user.role == "MANAGER" and (role != "MANAGER" or not payload.active):
        has_reports = (
            s.query(User.id)
            .filter(User.manager_id == user_id)
            .first()
        )
        if has_reports:
            raise HTTPException(
                400,
                "Reassign this manager's users before changing or deactivating the manager.",
            )
    manager_id_was_provided = "manager_id" in payload.model_fields_set
    if manager_id_was_provided:
        manager_id = payload.manager_id
    elif role == "USER":
        manager_id = user.manager_id
    else:
        manager_id = None
    if manager_id_was_provided:
        validate_manager_assignment(manager_id, role, s, user_id=user_id)

    user.username = username
    user.name = name
    user.role = role
    user.process = process
    user.daily_capacity = payload.daily_capacity
    user.active = payload.active
    user.manager_id = manager_id
    if payload.password is not None:
        user.password = payload.password
    s.commit()
    s.refresh(user)
    return ud(user)


@app.delete("/api/users/{user_id}")
def delete_user(
    user_id: int,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    user = s.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found.")
    has_entries = s.query(Entry.id).filter(Entry.user_id == user_id).first()
    has_leave = s.query(Leave.id).filter(Leave.user_id == user_id).first()
    has_reports = s.query(User.id).filter(User.manager_id == user_id).first()
    if has_entries or has_leave or has_reports:
        raise HTTPException(
            400,
            "This user has timesheet, leave, or assigned-user records. Reassign or deactivate the user instead.",
        )
    s.delete(user)
    s.commit()
    return {"ok": True}


@app.get("/api/tasks")
def get_tasks(
    active_only: bool = False,
    db: Session = Depends(get_db),
):
    query = db.query(Task)

    if active_only:
        query = query.filter(Task.active.is_(True))

    tasks = query.order_by(Task.name).all()

    return [
        {
            "id": task.id,
            "name": task.name,
            "process_supported": (task.process_supported),
            "active": task.active,
            "created_at": task.created_at,
        }
        for task in tasks
    ]


@app.get("/api/entries")
def get_entries(
    user_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_employee_ids = {
        employee.id
        for employee in visible_employees(
            db,
            current_user,
            active_only=False,
        )
    }
    if user_id is not None and user_id not in allowed_employee_ids:
        raise HTTPException(403, "You cannot access this employee's records.")

    query = db.query(Entry).options(
        joinedload(Entry.user),
        joinedload(Entry.fund),
        joinedload(Entry.allocation_group),
        joinedload(Entry.task),
        joinedload(Entry.client),
    )
    if user_id is not None:
        query = query.filter(Entry.user_id == user_id)
    else:
        query = query.filter(Entry.user_id.in_(allowed_employee_ids))

    entries = query.order_by(
        Entry.work_date.desc(),
        Entry.id.desc(),
    ).all()

    return [entry_to_dict(entry) for entry in entries]


def validate_entry_master_data(
    payload: EntryIn,
    db: Session,
):
    user = db.get(User, payload.user_id)
    if user is None or not user.active or user.role != "USER":
        raise HTTPException(
            status_code=400,
            detail="Select an active employee.",
        )

    if not payload.fund_id and not payload.allocation_group_id:
        raise HTTPException(
            status_code=400,
            detail=("Select a Fund or an Allocation Group."),
        )

    if payload.fund_id and payload.allocation_group_id:
        raise HTTPException(
            status_code=400,
            detail=("Select either a Fund or an Allocation Group, " "not both."),
        )

    if payload.fund_id:
        fund = db.get(Fund, payload.fund_id)

        if not fund or not fund.active:
            raise HTTPException(
                status_code=400,
                detail="Select an active Fund.",
            )

    if payload.allocation_group_id:
        group = db.get(
            AllocationGroup,
            payload.allocation_group_id,
        )

        if not group or not group.active:
            raise HTTPException(
                status_code=400,
                detail="Select an active Allocation Group.",
            )

    task = db.get(Task, payload.task_id)

    if not task or not task.active:
        raise HTTPException(
            status_code=400,
            detail="Select an active Task.",
        )

    if payload.client_id:
        client = db.get(
            Client,
            payload.client_id,
        )

        if not client or not client.active:
            raise HTTPException(
                status_code=400,
                detail="Select an active Client.",
            )

    process = (
        db.query(ProcessMaster)
        .filter(
            ProcessMaster.name == payload.process_supported,
            ProcessMaster.active.is_(True),
        )
        .first()
    )
    if process is None:
        raise HTTPException(
            status_code=400,
            detail="Select an active Process.",
        )


def employee_daily_capacity(user: User) -> float:
    return min(
        float(user.daily_capacity or DAILY_CAPACITY_HOURS),
        DAILY_CAPACITY_HOURS,
    )


def leave_capacity_details(user: User, stored_hours: float) -> tuple[str, float]:
    daily_capacity = employee_daily_capacity(user)
    hours = float(stored_hours)
    if abs(hours - DAILY_CAPACITY_HOURS) < 0.000001:
        return "FULL_DAY", daily_capacity
    if abs(hours - HALF_DAY_CAPACITY_HOURS) < 0.000001:
        return "HALF_DAY", daily_capacity / 2
    if abs(hours - daily_capacity) < 0.000001:
        return "FULL_DAY", daily_capacity
    if abs(hours - daily_capacity / 2) < 0.000001:
        return "HALF_DAY", daily_capacity / 2
    return "CUSTOM", min(hours, daily_capacity)


def validate_work_hours_against_leave(
    *,
    db: Session,
    user_id: int,
    work_date: date,
    new_hours: float,
    entry_id: int | None = None,
    additional_hours: float = 0,
):
    user = db.get(User, user_id)
    if user is None or not user.active or user.role != "USER":
        raise HTTPException(status_code=400, detail="Select an active employee.")

    leave_hours = sum(
        leave_capacity_details(user, leave.hours)[1]
        for leave in db.query(Leave)
        .filter(Leave.user_id == user_id, Leave.leave_date == work_date)
        .all()
    )
    daily_capacity = employee_daily_capacity(user)
    if leave_hours >= daily_capacity:
        raise HTTPException(
            status_code=400,
            detail=(
                "A full-day leave exists for this date. "
                "Working hours cannot be entered."
            ),
        )

    query = db.query(func.coalesce(func.sum(Entry.total_hrs), 0)).filter(
        Entry.user_id == user_id,
        Entry.work_date == work_date,
    )
    if entry_id is not None:
        query = query.filter(Entry.id != entry_id)
    existing_hours = float(query.scalar() or 0)
    requested_total = existing_hours + additional_hours + float(new_hours)
    if requested_total > MAX_WORK_HOURS_PER_DAY:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Daily working hours cannot exceed "
                f"{MAX_WORK_HOURS_PER_DAY:.2f}; the requested daily total "
                f"is {requested_total:.2f}."
            ),
        )


@app.post("/api/entries")
def create_entry(
    payload: EntryIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "MANAGER":
        raise HTTPException(403, "Managers have read-only timesheet access.")
    require_employee_access(payload.user_id, db, current_user)
    validate_entry_master_data(
        payload,
        db,
    )
    validate_work_hours_against_leave(
        db=db,
        user_id=payload.user_id,
        work_date=payload.work_date,
        new_hours=payload.total_hrs,
    )

    entry = Entry(**payload.model_dump())

    db.add(entry)
    db.commit()
    db.refresh(entry)

    return entry_to_dict(entry)


@app.post("/api/entries/bulk")
def create_entries_bulk(
    payload: BulkEntryIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "MANAGER":
        raise HTTPException(403, "Managers have read-only timesheet access.")
    additional_hours_by_day = defaultdict(float)
    for payload_entry in payload.entries:
        require_employee_access(payload_entry.user_id, db, current_user)
        validate_entry_master_data(payload_entry, db)
        key = (payload_entry.user_id, payload_entry.work_date)
        validate_work_hours_against_leave(
            db=db,
            user_id=payload_entry.user_id,
            work_date=payload_entry.work_date,
            new_hours=payload_entry.total_hrs,
            additional_hours=additional_hours_by_day[key],
        )
        additional_hours_by_day[key] += float(payload_entry.total_hrs)

    entries = [Entry(**payload_entry.model_dump()) for payload_entry in payload.entries]
    db.add_all(entries)
    db.commit()

    for entry in entries:
        db.refresh(entry)

    return [entry_to_dict(entry) for entry in entries]


@app.put("/api/entries/{entry_id}")
def update_entry(
    entry_id: int,
    payload: EntryIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = db.get(Entry, entry_id)

    if not entry:
        raise HTTPException(
            status_code=404,
            detail="Timesheet entry not found.",
        )

    if current_user.role == "MANAGER":
        raise HTTPException(403, "Managers have read-only timesheet access.")
    require_employee_access(entry.user_id, db, current_user)
    require_employee_access(payload.user_id, db, current_user)
    validate_entry_master_data(
        payload,
        db,
    )
    validate_work_hours_against_leave(
        db=db,
        user_id=payload.user_id,
        work_date=payload.work_date,
        new_hours=payload.total_hrs,
        entry_id=entry_id,
    )

    for field, value in payload.model_dump().items():
        setattr(entry, field, value)

    db.commit()
    db.refresh(entry)

    return entry_to_dict(entry)


@app.delete("/api/entries/{entry_id}")
def delete_entry(
    entry_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = db.get(Entry, entry_id)
    if entry is None:
        raise HTTPException(
            status_code=404,
            detail="Timesheet entry not found.",
        )
    if current_user.role == "MANAGER":
        raise HTTPException(403, "Managers have read-only timesheet access.")
    require_employee_access(entry.user_id, db, current_user)
    db.delete(entry)
    db.commit()
    return {"ok": True}


@app.get("/api/summary")
def summary(
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    start_date, end_date = resolve_report_range(None, None)
    return [
        {
            "id": row["employee"].id,
            "employee": row["employee"].name,
            "process": row["employee"].process,
            "hours": row["recorded_hours"],
            "capacity": row["available_capacity"],
            "utilization": row["utilization"],
        }
        for row in get_period_report_rows(
            s,
            start_date,
            end_date,
            employee_ids=report_employee_ids(s, current_user),
        )
    ]


MASTER_MODELS = {
    "funds": Fund,
    "tasks": Task,
    "clients": Client,
    "processes": ProcessMaster,
    "allocation-groups": AllocationGroup,
}


def master_model(kind: str):
    model = MASTER_MODELS.get(kind)
    if model is None:
        raise HTTPException(404, "Master record type not found.")
    return model


def master_is_referenced(kind: str, record_id: int, name: str, s: Session) -> bool:
    if kind == "funds":
        return s.query(Entry.id).filter(Entry.fund_id == record_id).first() is not None
    if kind == "tasks":
        return s.query(Entry.id).filter(Entry.task_id == record_id).first() is not None
    if kind == "clients":
        return s.query(Entry.id).filter(Entry.client_id == record_id).first() is not None
    if kind == "allocation-groups":
        return (
            s.query(Entry.id)
            .filter(Entry.allocation_group_id == record_id)
            .first()
            is not None
        )
    return any(
        query.first() is not None
        for query in (
            s.query(User.id).filter(User.process == name),
            s.query(Entry.id).filter(Entry.process_supported == name),
            s.query(Fund.id).filter(Fund.process_supported == name),
            s.query(Task.id).filter(Task.process_supported == name),
            s.query(AllocationGroup.id).filter(
                AllocationGroup.process_supported == name
            ),
        )
    )


def master_duplicate(kind: str, payload: MasterIn, s: Session, record_id=None):
    model = master_model(kind)
    query = s.query(model)
    if record_id is not None:
        query = query.filter(model.id != record_id)

    if kind == "funds":
        query = query.filter(Fund.code == payload.code, Fund.name == payload.name)
    else:
        query = query.filter(model.name == payload.name)
    return query.first() is not None


def build_master_record(kind: str, payload: MasterIn):
    values = {"name": payload.name, "active": payload.active}
    if kind == "funds":
        if not payload.code.strip() or payload.code.strip() == "-":
            raise HTTPException(400, "Fund ID is required.")
        values.update(
            code=payload.code.strip(),
            fund_type=payload.fund_type,
            process_supported=payload.process_supported,
        )
    elif kind in {"tasks", "allocation-groups"}:
        values["process_supported"] = payload.process_supported
    return master_model(kind)(**values)


def update_master_record(record, kind: str, payload: MasterIn):
    record.name = payload.name
    record.active = payload.active
    if kind == "funds":
        if not payload.code.strip() or payload.code.strip() == "-":
            raise HTTPException(400, "Fund ID is required.")
        record.code = payload.code.strip()
        record.fund_type = payload.fund_type
        record.process_supported = payload.process_supported
    elif kind in {"tasks", "allocation-groups"}:
        record.process_supported = payload.process_supported


@app.post("/api/admin/{kind}")
def master_add(
    kind: str,
    payload: MasterIn,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    payload.name = payload.name.strip()
    payload.code = payload.code.strip()
    master_model(kind)
    if not payload.name:
        raise HTTPException(400, "Name is required.")
    if master_duplicate(kind, payload, s):
        message = (
            "A Fund with the same ID and name already exists."
            if kind == "funds"
            else "A record with the same name already exists."
        )
        raise HTTPException(409, message)
    record = build_master_record(kind, payload)
    s.add(record)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        if kind == "funds" and master_duplicate(kind, payload, s):
            raise HTTPException(409, "A Fund with the same ID and name already exists.")
        raise
    return {"ok": True}


@app.post("/api/admin/funds/bulk")
def master_add_funds_bulk(
    payload: BulkFundsIn,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    records = []
    seen = set()

    for row_number, fund in enumerate(payload.funds, start=1):
        code = fund.code.strip()
        name = fund.name.strip()
        fund_type = fund.fund_type.strip()
        process_supported = fund.process_supported.strip()
        if not code or code == "-":
            raise HTTPException(400, f"Row {row_number}: Fund ID is required.")
        if not name:
            raise HTTPException(400, f"Row {row_number}: Fund name is required.")
        if not fund_type:
            raise HTTPException(400, f"Row {row_number}: Fund type is required.")
        if not process_supported:
            raise HTTPException(
                400,
                f"Row {row_number}: Process supported is required.",
            )

        key = (code, name)
        if key in seen:
            raise HTTPException(
                409,
                f"Row {row_number}: This Fund ID and name appear more than once.",
            )
        if s.query(Fund.id).filter(Fund.code == code, Fund.name == name).first():
            raise HTTPException(
                409,
                f"Row {row_number}: A fund with this ID and name already exists.",
            )
        seen.add(key)
        records.append(
            Fund(
                code=code,
                name=name,
                fund_type=fund_type,
                process_supported=process_supported,
                active=fund.active,
            )
        )

    s.add_all(records)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise HTTPException(409, "A fund in the import already exists.")
    return {"created": len(records)}


def add_bulk_named_master_records(
    kind: str,
    items: list[TaskIn | ClientIn],
    s: Session,
) -> int:
    records = []
    seen = set()
    for row_number, item in enumerate(items, start=1):
        name = item.name.strip()
        if not name:
            raise HTTPException(400, f"Row {row_number}: Name is required.")
        if name in seen:
            raise HTTPException(
                409,
                f"Row {row_number}: This name appears more than once.",
            )
        master_payload = MasterIn(
            name=name,
            process_supported=(
                item.process_supported.strip() if kind == "tasks" else "ALL"
            ),
            active=item.active,
        )
        if kind == "tasks" and not master_payload.process_supported:
            raise HTTPException(
                400,
                f"Row {row_number}: Process supported is required.",
            )
        if master_duplicate(kind, master_payload, s):
            raise HTTPException(
                409,
                f"Row {row_number}: A record with this name already exists.",
            )
        seen.add(name)
        records.append(build_master_record(kind, master_payload))

    s.add_all(records)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        raise HTTPException(409, "A record in the import already exists.")
    return len(records)


@app.post("/api/admin/tasks/bulk")
def master_add_tasks_bulk(
    payload: BulkTasksIn,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    return {"created": add_bulk_named_master_records("tasks", payload.tasks, s)}


@app.post("/api/admin/clients/bulk")
def master_add_clients_bulk(
    payload: BulkClientsIn,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    return {"created": add_bulk_named_master_records("clients", payload.clients, s)}


@app.put("/api/admin/{kind}/{i}")
def master_edit(
    kind: str,
    i: int,
    payload: MasterIn,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    payload.name = payload.name.strip()
    payload.code = payload.code.strip()
    model = master_model(kind)
    record = s.get(model, i)
    if record is None:
        raise HTTPException(404, "Record not found.")
    if not payload.name:
        raise HTTPException(400, "Name is required.")
    if master_duplicate(kind, payload, s, i):
        message = (
            "Another Fund already uses this ID and name."
            if kind == "funds"
            else "Another record already uses this name."
        )
        raise HTTPException(409, message)
    update_master_record(record, kind, payload)
    try:
        s.commit()
    except IntegrityError:
        s.rollback()
        if kind == "funds" and master_duplicate(kind, payload, s, i):
            raise HTTPException(409, "Another Fund already uses this ID and name.")
        raise
    return {"ok": True}


@app.delete("/api/admin/{kind}/{i}")
def master_delete(
    kind: str,
    i: int,
    s: Session = Depends(db),
    current_user: User = Depends(get_current_user),
):
    require_admin_role(current_user)
    model = master_model(kind)
    record = s.get(model, i)
    if record is None:
        raise HTTPException(404, "Record not found.")
    if master_is_referenced(kind, i, record.name, s):
        raise HTTPException(
            400,
            "This record is referenced by timesheet data. Mark it inactive instead.",
        )
    s.delete(record)
    s.commit()
    return {"ok": True}


def leave_to_dict(leave: Leave):
    leave_type, capacity_reduction = leave_capacity_details(
        leave.user,
        leave.hours,
    )
    return {
        "id": leave.id,
        "user_id": leave.user_id,
        "employee": leave.user.name,
        "leave_date": str(leave.leave_date),
        "hours": capacity_reduction,
        "leave_type": leave_type,
    }


@app.get("/api/funds")
def get_funds(
    active_only: bool = False,
    db: Session = Depends(get_db),
):
    query = db.query(Fund)

    if active_only:
        query = query.filter(Fund.active.is_(True))

    funds = query.order_by(Fund.name).all()

    return [fund_to_dict(fund) for fund in funds]


@app.get("/api/clients")
def get_clients(
    active_only: bool = False,
    db: Session = Depends(get_db),
):
    query = db.query(Client)

    if active_only:
        query = query.filter(Client.active.is_(True))

    return [
        {
            "id": client.id,
            "name": client.name,
            "active": client.active,
            "created_at": client.created_at,
        }
        for client in query.order_by(Client.name).all()
    ]


@app.get("/api/processes")
def get_processes(
    active_only: bool = False,
    db: Session = Depends(get_db),
):
    query = db.query(ProcessMaster)

    if active_only:
        query = query.filter(ProcessMaster.active.is_(True))

    return [
        {
            "id": process.id,
            "name": process.name,
            "active": process.active,
            "created_at": process.created_at,
        }
        for process in query.order_by(ProcessMaster.name).all()
    ]


@app.get("/api/allocation-groups")
def get_allocation_groups(
    active_only: bool = False,
    db: Session = Depends(get_db),
):
    query = db.query(AllocationGroup)

    if active_only:
        query = query.filter(AllocationGroup.active.is_(True))

    return [
        {
            "id": group.id,
            "name": group.name,
            "process_supported": (group.process_supported),
            "active": group.active,
            "created_at": group.created_at,
        }
        for group in query.order_by(AllocationGroup.name).all()
    ]


@app.get("/api/reports/weekly-timesheet")
def weekly_timesheet_report(
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    start_date, end_date = resolve_report_range(start_date, end_date)
    report_rows = get_period_report_rows(
        db,
        start_date,
        end_date,
        employee_ids=report_employee_ids(db, current_user),
    )
    results = []

    for row in report_rows:
        task_hours = defaultdict(float)
        fund_hours = defaultdict(float)
        allocation_hours = defaultdict(float)
        for entry in row["entries"]:
            task_hours[entry.task.name] += float(entry.total_hrs)
            if entry.fund_id:
                fund_hours[entry.fund.name] += float(entry.total_hrs)
            elif entry.allocation_group_id:
                allocation_hours[entry.allocation_group.name] += float(entry.total_hrs)

        results.append(
            {
                "employee_id": row["employee"].id,
                "employee": row["employee"].name,
                "process": row["employee"].process,
                "start_date": str(start_date),
                "end_date": str(end_date),
                "working_days": row["working_days"],
                "daily_capacity": row["daily_capacity"],
                "scheduled_capacity": row["scheduled_capacity"],
                "full_day_leaves": row["full_day_leaves"],
                "half_day_leaves": row["half_day_leaves"],
                "leave_hours": row["leave_hours"],
                "expected_hours": row["available_capacity"],
                "available_capacity": row["available_capacity"],
                "recorded_hours": row["recorded_hours"],
                "extra_missing_hours": row["missing_extra_hours"],
                "utilization": row["utilization"],
                "status": row["status"],
                "task_level": [
                    {"name": name, "hours": round(hours, 2)}
                    for name, hours in sorted(
                        task_hours.items(), key=lambda item: -item[1]
                    )
                ],
                "fund_level": [
                    {"name": name, "hours": round(hours, 2)}
                    for name, hours in sorted(
                        fund_hours.items(), key=lambda item: -item[1]
                    )
                ],
                "allocation_level": [
                    {"name": name, "hours": round(hours, 2)}
                    for name, hours in sorted(
                        allocation_hours.items(), key=lambda item: -item[1]
                    )
                ],
                "details": [entry_to_dict(entry) for entry in row["entries"]],
            }
        )

    return results


@app.get("/api/leaves")
def get_leaves(
    user_id: int | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed_employee_ids = {
        employee.id
        for employee in visible_employees(
            db,
            current_user,
            active_only=False,
        )
    }
    if user_id is not None and user_id not in allowed_employee_ids:
        raise HTTPException(403, "You cannot access this employee's records.")
    query = db.query(Leave).join(User).options(joinedload(Leave.user))
    if user_id is not None:
        query = query.filter(Leave.user_id == user_id)
    else:
        query = query.filter(Leave.user_id.in_(allowed_employee_ids))
    if start_date is not None:
        query = query.filter(Leave.leave_date >= start_date)
    if end_date is not None:
        query = query.filter(Leave.leave_date <= end_date)
    leaves = query.order_by(Leave.leave_date.desc(), User.name).all()
    return [leave_to_dict(leave) for leave in leaves]


@app.get("/api/calendar")
def get_calendar(
    start_date: date,
    end_date: date,
    employee_id: int | None = None,
    fund_id: int | None = None,
    process: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if start_date > end_date:
        raise HTTPException(400, "start_date must be on or before end_date.")
    if (end_date - start_date).days + 1 > 93:
        raise HTTPException(400, "Calendar ranges cannot exceed 93 days.")

    employees = visible_employees(db, current_user, active_only=True)
    employee_ids = {employee.id for employee in employees}
    if employee_id is not None:
        if employee_id not in employee_ids:
            raise HTTPException(403, "You cannot access this employee's calendar.")
        event_employee_ids = [employee_id]
    else:
        event_employee_ids = sorted(employee_ids)

    funds = (
        db.query(Fund)
        .join(Entry, Entry.fund_id == Fund.id)
        .filter(Entry.user_id.in_(employee_ids))
        .distinct()
        .order_by(Fund.code)
        .all()
    )
    processes = [
        row[0]
        for row in (
            db.query(Entry.process_supported)
            .filter(Entry.user_id.in_(employee_ids))
            .distinct()
            .order_by(Entry.process_supported)
            .all()
        )
    ]

    entry_query = (
        db.query(Entry)
        .options(
            joinedload(Entry.user),
            joinedload(Entry.fund),
            joinedload(Entry.allocation_group),
            joinedload(Entry.task),
            joinedload(Entry.client),
        )
        .filter(
            Entry.user_id.in_(event_employee_ids),
            Entry.work_date >= start_date,
            Entry.work_date <= end_date,
        )
    )
    if fund_id is not None:
        entry_query = entry_query.filter(Entry.fund_id == fund_id)
    if process:
        entry_query = entry_query.filter(Entry.process_supported == process)
    entries = entry_query.order_by(Entry.work_date, Entry.user_id, Entry.id).all()

    leave_query = (
        db.query(Leave)
        .options(joinedload(Leave.user))
        .filter(
            Leave.user_id.in_(event_employee_ids),
            Leave.leave_date >= start_date,
            Leave.leave_date <= end_date,
        )
    )
    leaves = leave_query.order_by(Leave.leave_date, Leave.user_id, Leave.id).all()

    events = []
    daily_totals = {}
    for entry in entries:
        employee_name = entry.user.name
        work_date = str(entry.work_date)
        fund_code = entry.fund.code if entry.fund else None
        allocation_group_name = (
            entry.allocation_group.name if entry.allocation_group else None
        )
        events.append(
            {
                "event_id": f"work-{entry.id}",
                "event_type": "WORK",
                "date": work_date,
                "user_id": entry.user_id,
                "employee_name": employee_name,
                "hours": float(entry.total_hrs),
                "recorded_hours": float(entry.total_hrs),
                "work_type": entry.work_type,
                "fund_id": entry.fund_id,
                "fund_code": fund_code,
                "fund_name": entry.fund.name if entry.fund else None,
                "allocation_group_id": entry.allocation_group_id,
                "allocation_group_name": allocation_group_name,
                "task_id": entry.task_id,
                "task_name": entry.task.name if entry.task else "",
                "client_name": entry.client.name if entry.client else "",
                "process_supported": entry.process_supported,
                "comments": entry.comments or "",
            }
        )
        key = (work_date, entry.user_id)
        total = daily_totals.setdefault(
            key,
            {
                "date": work_date,
                "user_id": entry.user_id,
                "employee_name": employee_name,
                "recorded_hours": 0.0,
                "leave_hours": 0.0,
            },
        )
        total["recorded_hours"] += float(entry.total_hrs)

    for leave in leaves:
        employee = leave.user
        leave_type, leave_hours = leave_capacity_details(employee, leave.hours)
        leave_date = str(leave.leave_date)
        events.append(
            {
                "event_id": f"leave-{leave.id}",
                "event_type": "LEAVE",
                "date": leave_date,
                "user_id": leave.user_id,
                "employee_name": employee.name,
                "leave_type": leave_type,
                "leave_label": (
                    "Full-day leave" if leave_type == "FULL_DAY" else "Half-day leave"
                ),
                "hours": leave_hours,
                "leave_hours": leave_hours,
                "leave_notes": "",
            }
        )
        key = (leave_date, leave.user_id)
        total = daily_totals.setdefault(
            key,
            {
                "date": leave_date,
                "user_id": leave.user_id,
                "employee_name": employee.name,
                "recorded_hours": 0.0,
                "leave_hours": 0.0,
            },
        )
        total["leave_hours"] += leave_hours

    events.sort(
        key=lambda event: (
            event["date"],
            event["employee_name"].casefold(),
            event["event_type"],
        )
    )
    daily_total_rows = sorted(
        (
            {
                **row,
                "recorded_hours": round(row["recorded_hours"], 2),
                "leave_hours": round(row["leave_hours"], 2),
            }
            for row in daily_totals.values()
        ),
        key=lambda row: (row["date"], row["employee_name"].casefold()),
    )
    scope = {
        "USER": "MY",
        "MANAGER": "TEAM",
        "ADMIN": "ORGANIZATION",
    }.get(current_user.role)
    if scope is None:
        raise HTTPException(403, "This account cannot view calendar data.")

    return {
        "scope": scope,
        "employees": [
            {"id": employee.id, "name": employee.name} for employee in employees
        ],
        "funds": [
            {"id": fund.id, "code": fund.code, "name": fund.name} for fund in funds
        ],
        "processes": processes,
        "events": events,
        "daily_totals": daily_total_rows,
    }


@app.post("/api/leaves")
def create_leave(
    payload: LeaveIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_employee_access(payload.user_id, db, current_user)
    user = (
        db.query(User)
        .filter(
            User.id == payload.user_id,
            User.role == "USER",
            User.active.is_(True),
        )
        .first()
    )
    if user is None:
        raise HTTPException(status_code=404, detail="Active employee not found.")
    if payload.leave_date.weekday() >= 5:
        raise HTTPException(
            status_code=400,
            detail="Leave can only be recorded on a weekday.",
        )
    if float(payload.hours) not in {
        HALF_DAY_CAPACITY_HOURS,
        DAILY_CAPACITY_HOURS,
    }:
        raise HTTPException(
            status_code=400,
            detail="Leave duration must be Full Day or Half Day.",
        )

    existing_leaves = (
        db.query(Leave)
        .filter(
            Leave.user_id == user.id,
            Leave.leave_date == payload.leave_date,
        )
        .all()
    )
    daily_capacity = employee_daily_capacity(user)
    existing_leave_hours = sum(
        leave_capacity_details(user, leave.hours)[1] for leave in existing_leaves
    )
    _, new_leave_hours = leave_capacity_details(user, payload.hours)
    if existing_leave_hours + new_leave_hours > daily_capacity + 0.000001:
        raise HTTPException(
            status_code=400,
            detail=(
                "Total leave for one date cannot exceed "
                f"{daily_capacity:g} hours."
            ),
        )

    existing_work_hours = float(
        db.query(func.coalesce(func.sum(Entry.total_hrs), 0))
        .filter(
            Entry.user_id == user.id,
            Entry.work_date == payload.leave_date,
        )
        .scalar()
        or 0
    )
    total_leave_hours = existing_leave_hours + new_leave_hours
    if total_leave_hours >= daily_capacity and existing_work_hours > 0:
        raise HTTPException(
            status_code=400,
            detail=(
                "A full-day leave cannot be recorded on a date with existing "
                "working hours. Correct the timesheet first."
            ),
        )

    leave = Leave(
        user_id=user.id,
        leave_date=payload.leave_date,
        hours=float(payload.hours),
    )
    db.add(leave)
    db.commit()
    db.refresh(leave)
    return leave_to_dict(leave)


@app.delete("/api/leaves/{leave_id}")
def delete_leave(
    leave_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    leave = db.get(Leave, leave_id)
    if leave is None:
        raise HTTPException(status_code=404, detail="Leave not found.")
    require_employee_access(leave.user_id, db, current_user)
    db.delete(leave)
    db.commit()
    return {"ok": True}

def weekday_count(start_date: date, end_date: date) -> int:
    total_days = (end_date - start_date).days + 1
    full_weeks, remaining_days = divmod(total_days, 7)
    remaining_weekdays = sum(
        (start_date.weekday() + offset) % 7 < 5
        for offset in range(remaining_days)
    )
    return full_weeks * 5 + remaining_weekdays


def resolve_report_range(
    start_date: date | None,
    end_date: date | None,
) -> tuple[date, date]:
    if start_date is None and end_date is None:
        today = date.today()
        start_date = today - timedelta(days=today.weekday())
        end_date = start_date + timedelta(days=4)
    elif start_date is None or end_date is None:
        raise HTTPException(
            status_code=400,
            detail="Provide both start_date and end_date.",
        )
    if start_date > end_date:
        raise HTTPException(
            status_code=400,
            detail="start_date must be on or before end_date.",
        )
    return start_date, end_date


def utilization_status(
    actual_hours: float,
    utilization: float | None,
    available_capacity: float,
    leave_hours: float,
) -> str:
    if available_capacity <= 0:
        if actual_hours > 0:
            return "ABOVE_CAPACITY"
        if leave_hours > 0:
            return "ON_LEAVE"
        return "BELOW_CAPACITY"
    if utilization is not None and utilization > 100:
        return "ABOVE_CAPACITY"
    if utilization is not None and utilization >= 80:
        return "ON_TRACK"
    return "BELOW_CAPACITY"


def calculate_period_metrics(
    employee: User,
    entries: list[Entry],
    leaves: list[Leave],
    start_date: date,
    end_date: date,
):
    working_days = weekday_count(start_date, end_date)
    daily_capacity = float(employee.daily_capacity or DAILY_CAPACITY_HOURS)
    scheduled_capacity = working_days * daily_capacity
    actual_hours = sum(float(entry.total_hrs) for entry in entries)
    leave_details = [
        leave_capacity_details(employee, leave.hours) for leave in leaves
    ]
    leave_hours = sum(capacity_reduction for _, capacity_reduction in leave_details)
    available_capacity = max(0, scheduled_capacity - leave_hours)
    utilization = (
        actual_hours / available_capacity * 100
        if available_capacity > 0
        else None
        if actual_hours > 0
        else 0
    )
    return {
        "working_days": working_days,
        "daily_capacity": daily_capacity,
        "scheduled_capacity": round(scheduled_capacity, 2),
        "full_day_leaves": sum(
            1 for leave_type, _ in leave_details if leave_type == "FULL_DAY"
        ),
        "half_day_leaves": sum(
            1 for leave_type, _ in leave_details if leave_type == "HALF_DAY"
        ),
        "leave_hours": round(leave_hours, 2),
        "available_capacity": round(available_capacity, 2),
        "recorded_hours": round(actual_hours, 2),
        "missing_extra_hours": round(actual_hours - available_capacity, 2),
        "utilization": round(utilization, 2) if utilization is not None else None,
        "status": utilization_status(
            actual_hours,
            utilization,
            available_capacity,
            leave_hours,
        ),
    }


def report_employee_ids(
    session: Session,
    current_user: User,
    employee_id: int | None = None,
) -> list[int]:
    allowed_ids = {
        employee.id
        for employee in visible_employees(
            session,
            current_user,
            active_only=True,
        )
    }
    if employee_id is not None:
        if employee_id not in allowed_ids:
            raise HTTPException(403, "You cannot access this employee's records.")
        return [employee_id]
    return sorted(allowed_ids)


def get_period_report_rows(
    session: Session,
    start_date: date,
    end_date: date,
    employee_id: int | None = None,
    process: str | None = None,
    employee_ids: list[int] | None = None,
):
    employee_query = session.query(User).filter(
        User.role == "USER",
        User.active.is_(True),
    )
    if employee_id is not None:
        employee_query = employee_query.filter(User.id == employee_id)
    if employee_ids is not None:
        employee_query = employee_query.filter(User.id.in_(employee_ids))
    if process:
        employee_query = employee_query.filter(User.process == process)
    employees = employee_query.order_by(User.name).all()
    employee_ids = [employee.id for employee in employees]
    if not employee_ids:
        return []

    entries = (
        session.query(Entry)
        .filter(
            Entry.user_id.in_(employee_ids),
            Entry.work_date >= start_date,
            Entry.work_date <= end_date,
        )
        .order_by(Entry.user_id, Entry.work_date, Entry.id)
        .all()
    )
    leaves = (
        session.query(Leave)
        .filter(
            Leave.user_id.in_(employee_ids),
            Leave.leave_date >= start_date,
            Leave.leave_date <= end_date,
        )
        .order_by(Leave.user_id, Leave.leave_date, Leave.id)
        .all()
    )
    entries_by_user = defaultdict(list)
    leaves_by_user = defaultdict(list)
    for entry in entries:
        entries_by_user[entry.user_id].append(entry)
    for leave in leaves:
        leaves_by_user[leave.user_id].append(leave)

    working_days = weekday_count(start_date, end_date)
    rows = []
    for employee in employees:
        employee_entries = entries_by_user[employee.id]
        employee_leaves = leaves_by_user[employee.id]
        rows.append(
            {
                **calculate_period_metrics(
                    employee,
                    employee_entries,
                    employee_leaves,
                    start_date,
                    end_date,
                ),
                "employee": employee,
                "entries": employee_entries,
                "leaves": employee_leaves,
            }
        )
    return rows


@app.get("/api/reports/weekly-utilization")
def weekly_utilization_report(
    start_date: date | None = None,
    end_date: date | None = None,
    employee_id: int | None = None,
    process: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    start_date, end_date = resolve_report_range(start_date, end_date)
    permitted_employee_ids = report_employee_ids(db, current_user, employee_id)
    return [
        {
            "employee_id": row["employee"].id,
            "employee": row["employee"].name,
            "process": row["employee"].process,
            "daily_capacity": row["daily_capacity"],
            "start_date": str(start_date),
            "end_date": str(end_date),
            "working_days": row["working_days"],
            "scheduled_capacity": row["scheduled_capacity"],
            "full_day_leaves": row["full_day_leaves"],
            "half_day_leaves": row["half_day_leaves"],
            "leave_hours": row["leave_hours"],
            "available_capacity": row["available_capacity"],
            "actual_hours": row["recorded_hours"],
            "missing_extra_hours": row["missing_extra_hours"],
            "utilization": row["utilization"],
            "status": row["status"],
        }
        for row in get_period_report_rows(
            db,
            start_date,
            end_date,
            process=process,
            employee_ids=permitted_employee_ids,
        )
    ]





# -----------------------------------------------------------------------------
# Full utilization workbook export
# -----------------------------------------------------------------------------

NAVY = "173B67"
DARK_NAVY = "102A43"
TEAL = "0E9F9A"
LIGHT_TEAL = "DDF4F2"
LIGHT_BLUE = "EAF1F8"
WHITE = "FFFFFF"
GREEN = "D9EAD3"
AMBER = "FCE5CD"
PURPLE = "E4D9F5"
RED = "F4CCCC"
GREY = "E7ECF2"
THIN_GREY = Side(style="thin", color="D9E2EC")


def safe_sheet_title(value: str, used: set[str]) -> str:
    title = re.sub(r"[\\/*?:\[\]]", "-", value or "Employee").strip() or "Employee"
    title = title[:31]
    base = title
    counter = 2
    while title.lower() in used:
        suffix = f" {counter}"
        title = f"{base[:31-len(suffix)]}{suffix}"
        counter += 1
    used.add(title.lower())
    return title


def style_title(ws, title: str, subtitle: str, end_column: int):
    ws.sheet_view.showGridLines = False
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=end_column)
    cell = ws.cell(1, 1, title)
    cell.fill = PatternFill("solid", fgColor=NAVY)
    cell.font = Font(color=WHITE, bold=True, size=16)
    cell.alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 28
    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=end_column)
    sub = ws.cell(2, 1, subtitle)
    sub.fill = PatternFill("solid", fgColor=LIGHT_BLUE)
    sub.font = Font(color=DARK_NAVY, italic=True, size=10)
    sub.alignment = Alignment(vertical="center")


def style_header(ws, row: int, start_column: int, end_column: int, fill: str = TEAL):
    for col in range(start_column, end_column + 1):
        cell = ws.cell(row, col)
        cell.fill = PatternFill("solid", fgColor=fill)
        cell.font = Font(color=WHITE, bold=True)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(bottom=THIN_GREY)
    ws.row_dimensions[row].height = 28


def style_section(ws, row: int, title: str, end_column: int):
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=end_column)
    cell = ws.cell(row, 1, title)
    cell.fill = PatternFill("solid", fgColor=NAVY)
    cell.font = Font(color=WHITE, bold=True, size=11)
    cell.alignment = Alignment(vertical="center")


def autosize(ws, minimum: int = 10, maximum: int = 48):
    for column_cells in ws.columns:
        letter = get_column_letter(column_cells[0].column)
        width = minimum
        for cell in column_cells:
            if cell.value is not None:
                width = max(width, min(maximum, len(str(cell.value)) + 2))
        ws.column_dimensions[letter].width = width


def add_table(ws, start_row: int, end_row: int, end_column: int, name: str):
    if end_row <= start_row:
        return
    reference = f"A{start_row}:{get_column_letter(end_column)}{end_row}"
    table = Table(displayName=re.sub(r"[^A-Za-z0-9_]", "_", name)[:250], ref=reference)
    table.tableStyleInfo = TableStyleInfo(
        name="TableStyleMedium2",
        showFirstColumn=False,
        showLastColumn=False,
        showRowStripes=True,
        showColumnStripes=False,
    )
    ws.add_table(table)


def status_fill(status: str) -> PatternFill:
    color = {
        "ON_TRACK": GREEN,
        "BELOW_CAPACITY": AMBER,
        "ABOVE_CAPACITY": PURPLE,
        "ON_LEAVE": LIGHT_BLUE,
    }.get(status, RED)
    return PatternFill("solid", fgColor=color)


def build_full_utilization_workbook(
    db: Session,
    start_date: date,
    end_date: date,
    employee_id: int | None = None,
    process: str | None = None,
    employee_ids: list[int] | None = None,
):
    start_date, end_date = resolve_report_range(start_date, end_date)
    report_rows = get_period_report_rows(
        db,
        start_date,
        end_date,
        employee_id=employee_id,
        process=process,
        employee_ids=employee_ids,
    )
    if not report_rows:
        raise HTTPException(status_code=404, detail="No active employees found for export.")

    entries_by_user = defaultdict(list)
    leaves_by_user = defaultdict(list)
    for report_row in report_rows:
        employee_id_for_row = report_row["employee"].id
        entries_by_user[employee_id_for_row] = report_row["entries"]
        leaves_by_user[employee_id_for_row] = report_row["leaves"]
    employees = [report_row["employee"] for report_row in report_rows]
    entries = [
        entry
        for employee_entries in entries_by_user.values()
        for entry in employee_entries
    ]
    leaves = [
        leave
        for employee_leaves in leaves_by_user.values()
        for leave in employee_leaves
    ]
    summaries = []
    for report_row in report_rows:
        employee_entries = report_row["entries"]
        actual = report_row["recorded_hours"]
        fund_hours = round(
            sum(
                float(entry.total_hrs)
                for entry in employee_entries
                if entry.fund_id
            ),
            2,
        )
        allocation_hours = round(
            sum(
                float(entry.total_hrs)
                for entry in employee_entries
                if not entry.fund_id and entry.allocation_group_id
            ),
            2,
        )
        general_hours = round(actual - fund_hours - allocation_hours, 2)
        summaries.append(
            {
                **report_row,
                "scheduled": report_row["scheduled_capacity"],
                "full_days": report_row["full_day_leaves"],
                "half_days": report_row["half_day_leaves"],
                "available": report_row["available_capacity"],
                "actual": actual,
                "missing_extra": report_row["missing_extra_hours"],
                "fund_hours": fund_hours,
                "allocation_hours": allocation_hours,
                "general_hours": general_hours,
            }
        )

    wb = Workbook()
    wb.remove(wb.active)
    report_range = f"{start_date.strftime('%d-%b-%Y')} to {end_date.strftime('%d-%b-%Y')}"

    # 1. Consolidated detailed entries
    ws = wb.create_sheet("TIMESHEETS")
    detail_headers = [
        "Employee", "Date", "Total Hrs", "Type", "Fund / Allocation Group",
        "Fund Code", "Task", "Client Name", "Comments", "Process Supported",
    ]
    style_title(ws, "CONSOLIDATED TIMESHEETS", report_range, len(detail_headers))
    for col, value in enumerate(detail_headers, 1): ws.cell(4, col, value)
    style_header(ws, 4, 1, len(detail_headers))
    row = 5
    for entry in entries:
        allocation_name = entry.fund.name if entry.fund else entry.allocation_group.name if entry.allocation_group else "General"
        values = [
            entry.user.name, entry.work_date, float(entry.total_hrs), entry.work_type,
            allocation_name, entry.fund.code if entry.fund else "-", entry.task.name,
            entry.client.name if entry.client else "", entry.comments or "", entry.process_supported,
        ]
        for col, value in enumerate(values, 1): ws.cell(row, col, value)
        ws.cell(row, 2).number_format = "dd-mmm-yyyy"
        ws.cell(row, 3).number_format = "0.00"
        row += 1
    add_table(ws, 4, row - 1, len(detail_headers), "ConsolidatedTimesheets")
    ws.freeze_panes = "A5"; ws.auto_filter.ref = f"A4:J{max(4,row-1)}"; autosize(ws)

    # 2. Monthly / selected period summary
    ws = wb.create_sheet("Monthly Summary")
    summary_headers = [
        "Employee", "Process", "Report Start", "Report End", "Working Days",
        "Daily Capacity", "Scheduled Hours", "Full-Day Leaves", "Half-Day Leaves",
        "Leave Hours", "Available Capacity", "Recorded Hours", "Missing / Extra Hours",
        "Utilized Capacity %", "Fund Hours", "Allocation Group Hours", "General Activity Hours", "Status",
    ]
    style_title(ws, "UTILIZATION SUMMARY", report_range, len(summary_headers))
    for col, value in enumerate(summary_headers, 1): ws.cell(4, col, value)
    style_header(ws, 4, 1, len(summary_headers))
    row = 5
    for item in summaries:
        values = [
            item["employee"].name, item["employee"].process, start_date, end_date,
            item["working_days"], item["daily_capacity"], item["scheduled"], item["full_days"],
            item["half_days"], item["leave_hours"], item["available"], item["actual"],
            item["missing_extra"],
            item["utilization"] / 100 if item["utilization"] is not None else None,
            item["fund_hours"],
            item["allocation_hours"], item["general_hours"], item["status"],
        ]
        for col, value in enumerate(values, 1): ws.cell(row, col, value)
        for col in [3,4]: ws.cell(row,col).number_format="dd-mmm-yyyy"
        for col in [6,7,10,11,12,13,15,16,17]: ws.cell(row,col).number_format="0.00"
        ws.cell(row,14).number_format="0.00%"; ws.cell(row,18).fill=status_fill(item["status"])
        row += 1
    add_table(ws, 4, row - 1, len(summary_headers), "UtilizationSummary")
    ws.freeze_panes="A5"; autosize(ws)

    # 3. Weekly summary, grouped by each calendar week intersecting the range.
    ws = wb.create_sheet("Weekly Summary")
    weekly_headers = [
        "Week Start",
        "Week End",
        "Employee",
        "Process",
        "Scheduled Capacity",
        "Leave Hours",
        "Available Capacity",
        "Recorded Hours",
        "Missing / Extra Hours",
        "Utilization %",
        "Status",
    ]
    style_title(ws, "WEEKLY UTILIZATION SUMMARY", report_range, len(weekly_headers))
    for col, value in enumerate(weekly_headers, 1):
        ws.cell(4, col, value)
    style_header(ws, 4, 1, len(weekly_headers))
    row = 5
    week_start = start_date - timedelta(days=start_date.weekday())
    while week_start <= end_date:
        period_start = max(start_date, week_start)
        period_end = min(end_date, week_start + timedelta(days=6))
        for item in summaries:
            weekly_entries = [
                entry
                for entry in item["entries"]
                if period_start <= entry.work_date <= period_end
            ]
            weekly_leaves = [
                leave
                for leave in item["leaves"]
                if period_start <= leave.leave_date <= period_end
            ]
            weekly_metrics = calculate_period_metrics(
                item["employee"],
                weekly_entries,
                weekly_leaves,
                period_start,
                period_end,
            )
            values = [
                week_start,
                week_start + timedelta(days=4),
                item["employee"].name,
                item["employee"].process,
                weekly_metrics["scheduled_capacity"],
                weekly_metrics["leave_hours"],
                weekly_metrics["available_capacity"],
                weekly_metrics["recorded_hours"],
                weekly_metrics["missing_extra_hours"],
                weekly_metrics["utilization"] / 100
                if weekly_metrics["utilization"] is not None
                else None,
                weekly_metrics["status"],
            ]
            for col, value in enumerate(values, 1):
                ws.cell(row, col, value)
            ws.cell(row, 1).number_format = ws.cell(row, 2).number_format = (
                "dd-mmm-yyyy"
            )
            for col in range(5, 10):
                ws.cell(row, col).number_format = "0.00"
            ws.cell(row, 10).number_format = "0.00%"
            ws.cell(row, 11).fill = status_fill(weekly_metrics["status"])
            row += 1
        week_start += timedelta(days=7)
    add_table(ws, 4, row - 1, len(weekly_headers), "WeeklySummary")
    ws.freeze_panes = "A5"
    autosize(ws)

    # 4-6. Aggregations
    employee_total = {item["employee"].id: item["actual"] for item in summaries}
    aggregations = [
        ("Task Level View", lambda e: e.task.name, ["Employee","Process","Task","Hours","% of Employee Hours"]),
        ("Fund Level View", lambda e: e.fund.name if e.fund else None, ["Employee","Fund ID","Fund Name","Fund Type","Process","Hours","% of Employee Hours"]),
        (
            "Allocation Group View",
            lambda e: e.allocation_group.name
            if not e.fund_id and e.allocation_group
            else None,
            ["Employee", "Allocation Group", "Process", "Task", "Hours", "% of Employee Hours"],
        ),
    ]
    for sheet_name, key_func, headers in aggregations:
        ws=wb.create_sheet(sheet_name);style_title(ws,sheet_name.upper(),report_range,len(headers))
        for col,value in enumerate(headers,1):ws.cell(4,col,value)
        style_header(ws,4,1,len(headers));row=5;grouped=defaultdict(float);meta={}
        for entry in entries:
            key=key_func(entry)
            if not key:continue
            if sheet_name=="Task Level View":group=(entry.user_id,key);meta[group]=[entry.user.name,entry.process_supported,key]
            elif sheet_name=="Fund Level View":group=(entry.user_id,entry.fund_id);meta[group]=[entry.user.name,entry.fund.code,entry.fund.name,entry.fund.fund_type,entry.process_supported]
            else:group=(entry.user_id,entry.allocation_group_id,entry.task_id);meta[group]=[entry.user.name,entry.allocation_group.name,entry.process_supported,entry.task.name]
            grouped[group]+=float(entry.total_hrs)
        for group,hours in sorted(grouped.items(),key=lambda x:(meta[x[0]][0],-x[1])):
            employee_id=group[0];pct=hours/employee_total.get(employee_id,1) if employee_total.get(employee_id,0) else 0
            vals=meta[group]+[round(hours,2),pct]
            for col,value in enumerate(vals,1):ws.cell(row,col,value)
            ws.cell(row,len(headers)-1).number_format="0.00";ws.cell(row,len(headers)).number_format="0.00%";row+=1
        add_table(ws,4,row-1,len(headers),re.sub(r"\W","",sheet_name));ws.freeze_panes="A5";autosize(ws)

    # 7. Leave details
    ws=wb.create_sheet("Leave Details");leave_headers=["Employee","Leave Date","Leave Duration","Capacity Reduction","Week Start","Week End"]
    style_title(ws,"LEAVE DETAILS",report_range,len(leave_headers))
    for col,value in enumerate(leave_headers,1):ws.cell(4,col,value)
    style_header(ws,4,1,len(leave_headers));row=5
    for leave in leaves:
        leave_week_start = leave.leave_date - timedelta(days=leave.leave_date.weekday())
        leave_week_end = leave_week_start + timedelta(days=4)
        leave_type, capacity_reduction = leave_capacity_details(
            leave.user,
            leave.hours,
        )
        vals=[leave.user.name,leave.leave_date,"Full Day" if leave_type=="FULL_DAY" else "Half Day",capacity_reduction,leave_week_start,leave_week_end]
        for col,value in enumerate(vals,1):ws.cell(row,col,value)
        ws.cell(row,2).number_format=ws.cell(row,5).number_format=ws.cell(row,6).number_format="dd-mmm-yyyy";ws.cell(row,4).number_format="0.00";row+=1
    add_table(ws,4,row-1,len(leave_headers),"LeaveDetails");ws.freeze_panes="A5";autosize(ws)

    # 8. Definitions
    ws=wb.create_sheet("Descriptions");headers=["Term","Definition"]
    style_title(ws,"REPORT DEFINITIONS",report_range,2)
    for col,value in enumerate(headers,1):ws.cell(4,col,value)
    style_header(ws,4,1,2)
    descriptions=[
        ("Scheduled Capacity","Weekdays in the selected period multiplied by the employee's daily capacity."),
        ("Leave Hours","Full Day reduces capacity by the employee's daily capacity; Half Day reduces it by half."),
        ("Available Capacity","Scheduled Capacity minus Leave Hours."),
        ("Recorded Hours","Sum of detailed working-hour entries."),
        ("Missing / Extra Hours","Recorded Hours minus Available Capacity."),
        ("Utilized Capacity %","Recorded Hours divided by Available Capacity."),
        ("Fund","A real fund maintained by Admin and identified by its Fund Code and Name."),
        ("Allocation Group","A shared allocation category such as Allocate to All Funds."),
        ("General Activity","Work not assigned to a specific fund or allocation group."),
        ("Full-Day Leave","Reduces available capacity by the employee's daily capacity; no work hours should be entered."),
        ("Half-Day Leave","Reduces available capacity by half of the employee's daily capacity; additional recorded work counts as overutilization."),
    ]
    for row,(term,definition) in enumerate(descriptions,5):ws.cell(row,1,term);ws.cell(row,2,definition)
    add_table(ws,4,4+len(descriptions),2,"DescriptionsTable");ws.column_dimensions["A"].width=28;ws.column_dimensions["B"].width=95

    # 9. Individual employee sheets
    used={ws.title.lower() for ws in wb.worksheets}
    for item in summaries:
        employee=item["employee"];ws=wb.create_sheet(safe_sheet_title(employee.name,used))
        style_title(ws,f"{employee.name.upper()} - UTILIZATION TRACKER",report_range,10)
        summary_pairs=[
            ("Employee",employee.name),("Process",employee.process),("Report Start",start_date),("Report End",end_date),
            ("Working Days",item["working_days"]),("Scheduled Capacity",item["scheduled"]),("Full-Day Leaves",item["full_days"]),
            ("Half-Day Leaves",item["half_days"]),("Leave Hours",item["leave_hours"]),("Available Capacity",item["available"]),
            ("Recorded Hours",item["actual"]),("Missing / Extra Hours",item["missing_extra"]),("Utilization %",item["utilization"]/100 if item["utilization"] is not None else None),("Status",item["status"]),
        ]
        for index,(label,value) in enumerate(summary_pairs):
            row=4+(index//2);col=1+(index%2)*3
            ws.cell(row,col,label).fill=PatternFill("solid",fgColor=LIGHT_TEAL);ws.cell(row,col).font=Font(bold=True,color=DARK_NAVY)
            ws.cell(row,col+1,value)
        ws["B5"].number_format=ws["E5"].number_format="dd-mmm-yyyy";ws["B10"].number_format="0.00%";ws["E10"].fill=status_fill(item["status"])
        detail_start=13;style_section(ws,detail_start,"DETAILED TIMESHEET",10)
        for col,value in enumerate(detail_headers[1:],1):ws.cell(detail_start+1,col,value)
        style_header(ws,detail_start+1,1,9);row=detail_start+2
        for entry in entries_by_user[employee.id]:
            allocation_name=entry.fund.name if entry.fund else entry.allocation_group.name if entry.allocation_group else "General"
            vals=[entry.work_date,float(entry.total_hrs),entry.work_type,allocation_name,entry.fund.code if entry.fund else "-",entry.task.name,entry.client.name if entry.client else "",entry.comments or "",entry.process_supported]
            for col,value in enumerate(vals,1):ws.cell(row,col,value)
            ws.cell(row,1).number_format="dd-mmm-yyyy";ws.cell(row,2).number_format="0.00";row+=1
        add_table(ws,detail_start+1,row-1,9,f"Details_{employee.id}")
        task_start=row+2;style_section(ws,task_start,"TASK SUMMARY",3);ws.cell(task_start+1,1,"Task");ws.cell(task_start+1,2,"Hours");ws.cell(task_start+1,3,"Percentage");style_header(ws,task_start+1,1,3)
        task_totals=defaultdict(float)
        for entry in entries_by_user[employee.id]:task_totals[entry.task.name]+=float(entry.total_hrs)
        row=task_start+2
        for name,hours in sorted(task_totals.items(),key=lambda x:-x[1]):ws.cell(row,1,name);ws.cell(row,2,round(hours,2));ws.cell(row,3,hours/item["actual"] if item["actual"] else 0);ws.cell(row,2).number_format="0.00";ws.cell(row,3).number_format="0.00%";row+=1
        fund_start=row+2;style_section(ws,fund_start,"FUND / ALLOCATION SUMMARY",3);ws.cell(fund_start+1,1,"Fund / Allocation Group");ws.cell(fund_start+1,2,"Hours");ws.cell(fund_start+1,3,"Percentage");style_header(ws,fund_start+1,1,3)
        allocation_totals=defaultdict(float)
        for entry in entries_by_user[employee.id]:
            name=entry.fund.name if entry.fund else entry.allocation_group.name if entry.allocation_group else "General";allocation_totals[name]+=float(entry.total_hrs)
        row=fund_start+2
        for name,hours in sorted(allocation_totals.items(),key=lambda x:-x[1]):ws.cell(row,1,name);ws.cell(row,2,round(hours,2));ws.cell(row,3,hours/item["actual"] if item["actual"] else 0);ws.cell(row,2).number_format="0.00";ws.cell(row,3).number_format="0.00%";row+=1
        ws.freeze_panes="A15";autosize(ws)

    output=BytesIO();wb.save(output);output.seek(0)
    return output


@app.get("/api/reports/weekly-utilization/export")
def export_full_utilization_workbook(
    start_date: date,
    end_date: date,
    employee_id: int | None = None,
    process: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    permitted_employee_ids = report_employee_ids(db, current_user, employee_id)
    output = build_full_utilization_workbook(
        db=db,
        start_date=start_date,
        end_date=end_date,
        process=process,
        employee_ids=permitted_employee_ids,
    )
    filename = f"Weekly Utilization Tracker_{end_date.strftime('%b-%d-%Y')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def monthly_date_ranges(start_date: date, end_date: date):
    start_date, end_date = resolve_report_range(start_date, end_date)
    month = start_date.replace(day=1)
    while True:
        month_end = month.replace(day=monthrange(month.year, month.month)[1])
        yield max(start_date, month), min(end_date, month_end)
        if month_end >= end_date:
            break
        month = month_end + timedelta(days=1)


def monthly_employee_utilization(report_row, start_date: date, end_date: date):
    return calculate_period_metrics(
        report_row["employee"],
        [entry for entry in report_row["entries"] if start_date <= entry.work_date <= end_date],
        [leave for leave in report_row["leaves"] if start_date <= leave.leave_date <= end_date],
        start_date,
        end_date,
    )


def aggregate_monthly_utilization(
    session: Session,
    start_date: date,
    end_date: date,
    employee_ids: list[int],
    process: str | None = None,
):
    ranges = list(monthly_date_ranges(start_date, end_date))
    rows = get_period_report_rows(
        session, start_date, end_date, process=process, employee_ids=employee_ids
    )
    return [
        {
            "employee_id": row["employee"].id,
            "employee": row["employee"].name,
            "process": row["employee"].process,
            "months": [
                {
                    "month": period_start.strftime("%Y-%m"),
                    "start_date": period_start.isoformat(),
                    "end_date": period_end.isoformat(),
                    **monthly_employee_utilization(row, period_start, period_end),
                }
                for period_start, period_end in ranges
            ],
        }
        for row in rows
    ]


@app.get("/api/reports/monthly-utilization")
def monthly_utilization_report(
    start_date: date,
    end_date: date,
    employee_id: int | None = None,
    process: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return aggregate_monthly_utilization(
        db, start_date, end_date, report_employee_ids(db, current_user, employee_id), process
    )


def create_monthly_combination_chart(ws, month_count: int, end_date: date):
    last_column = month_count + 1
    categories = Reference(ws, min_col=2, max_col=last_column, min_row=5)
    chart = BarChart()
    chart.type = "col"
    chart.grouping = "stacked"
    chart.overlap = 100
    chart.y_axis.title = "Monthly Hours"
    chart.x_axis.title = "Months"
    chart.x_axis.delete = False
    chart.y_axis.delete = False
    chart.x_axis.title.overlay = False
    chart.y_axis.title.overlay = False
    chart.x_axis.axPos = "b"
    chart.x_axis.tickLblPos = "nextTo"
    chart.y_axis.tickLblPos = "nextTo"
    chart.x_axis.numFmt = "mmm-yy"
    chart.y_axis.numFmt = "0"
    chart.add_data(Reference(ws, min_col=1, max_col=last_column, min_row=6), titles_from_data=True, from_rows=True)
    chart.add_data(Reference(ws, min_col=1, max_col=last_column, min_row=11), titles_from_data=True, from_rows=True)
    chart.set_categories(categories)
    chart.series[0].tx = SeriesLabel(
        v=f"Available Capacity till {end_date.strftime('%d-%b-%y')}"
    )
    chart.series[0].graphicalProperties.solidFill = "8DB255"
    chart.series[1].graphicalProperties.solidFill = "FF9945"
    chart.dLbls = DataLabelList(
        showVal=True, showLegendKey=False, showSerName=False, showCatName=False,
        showPercent=False, showBubbleSize=False, showLeaderLines=False,
        numFmt="0.0", dLblPos="ctr",
    )
    chart.visible_cells_only = False
    chart.legend.position = "t"
    chart.legend.overlay = False
    chart.width = 25
    chart.height = 12

    line = LineChart()
    line.add_data(Reference(ws, min_col=1, max_col=last_column, min_row=8), titles_from_data=True, from_rows=True)
    line.set_categories(categories)
    line.y_axis.axId = 200
    line.y_axis.title = "Utilization %"
    line.y_axis.delete = False
    line.y_axis.title.overlay = False
    line.y_axis.axPos = "r"
    line.y_axis.tickLblPos = "nextTo"
    line.y_axis.majorGridlines = None
    line.y_axis.numFmt = "0.0%"
    line.y_axis.crosses = "max"
    line.y_axis.scaling.min = 0
    line.series[0].graphicalProperties.line.solidFill = "2763A0"
    line.series[0].marker.symbol = "x"
    line.series[0].marker.graphicalProperties.line.solidFill = "2763A0"
    line.dLbls = DataLabelList(
        showVal=True, showLegendKey=False, showSerName=False, showCatName=False,
        showPercent=False, showBubbleSize=False, showLeaderLines=False,
        numFmt="0.0%", dLblPos="t",
    )
    chart += line
    ws.add_chart(chart, "A13")


def create_monthly_worksheet(wb, report_row, end_date: date, used: set[str]):
    ws = wb.create_sheet(safe_sheet_title(report_row["employee"], used))
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 38
    ws["A1"] = "Analyst"
    ws["B1"] = report_row["employee"]
    ws["B1"].data_type = "s"
    ws["A2"] = "Updated as of:"
    ws["B2"] = end_date
    ws["B2"].number_format = "dd-mmm-yy"
    for cell in (ws["A1"], ws["A2"]):
        cell.font = Font(bold=True, italic=True)
    month_count = len(report_row["months"])
    style_section(ws, 4, "Monthly Usage and Billing Summary", month_count + 1)
    labels = {
        5: "Utilization (in hrs)",
        6: "Available Capacity",
        7: "Overutilized / (Unused) Capacity",
        8: "% Utilization",
        9: "Total Used Capacity",
        11: "Overutilized Capacity",
    }
    for row, label in labels.items():
        ws.cell(row, 1, label)
    for column, month in enumerate(report_row["months"], 2):
        ws.column_dimensions[get_column_letter(column)].width = 16
        month_cell = ws.cell(5, column, date.fromisoformat(month["month"] + "-01"))
        month_cell.number_format = "mmm-yy"
        ws.cell(6, column, month["available_capacity"])
        ws.cell(7, column, month["missing_extra_hours"])
        ws.cell(8, column, month["utilization"] / 100 if month["utilization"] is not None else None)
        ws.cell(9, column, month["recorded_hours"])
        if month["missing_extra_hours"] > 0:
            ws.cell(11, column, month["missing_extra_hours"])
        for row in (6, 7, 9):
            ws.cell(row, column).number_format = '0.0;[Red](0.0)'
        ws.cell(8, column).number_format = "0.0%"
        for row in (6, 9):
            ws.cell(row, column).font = Font(color="008000", italic=True)
    for row in range(5, 10):
        for column in range(1, month_count + 2):
            cell = ws.cell(row, column)
            cell.border = Border(bottom=THIN_GREY)
            cell.alignment = Alignment(horizontal="left" if column == 1 else "center")
            if row == 5:
                cell.fill = PatternFill("solid", fgColor="F2DCDB")
                cell.font = Font(bold=True)
    ws.row_dimensions[11].hidden = True
    create_monthly_combination_chart(ws, month_count, end_date)
    return ws


def build_monthly_utilization_workbook(report_rows, end_date: date):
    if not report_rows:
        raise HTTPException(status_code=404, detail="No active employees found for export.")
    wb = Workbook()
    wb.remove(wb.active)
    used = set()
    for row in report_rows:
        create_monthly_worksheet(wb, row, end_date, used)
    output = BytesIO()
    wb.save(output)
    output.seek(0)
    return output


@app.get("/api/reports/monthly-utilization/export")
def export_monthly_utilization(
    start_date: date,
    end_date: date,
    employee_id: int | None = None,
    process: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = monthly_utilization_report(
        start_date, end_date, employee_id, process, db, current_user
    )
    output = build_monthly_utilization_workbook(rows, end_date)
    filename = f"Monthly Utilization_{end_date.isoformat()}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
