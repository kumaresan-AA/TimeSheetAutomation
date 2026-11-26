from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import sqlite3
from pathlib import Path
from sqlalchemy import (
    create_engine,
    Column,
    Integer,
    String,
    Float,
    Boolean,
    Date,
    ForeignKey,
    func,
)
from sqlalchemy.orm import declarative_base, sessionmaker, Session, relationship
from datetime import date

BACKEND_DIR = Path(__file__).resolve().parent.parent
DATABASE_FILE = BACKEND_DIR / "timesheet_poc.db"
DB = f"sqlite:///{DATABASE_FILE.as_posix()}"
engine = create_engine(DB, connect_args={"check_same_thread": False})
Local = sessionmaker(bind=engine)
Base = declarative_base()


def migrate_existing_database():
    connection = sqlite3.connect(DATABASE_FILE)
    try:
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

        entry_columns = (
            {row[1] for row in connection.execute("PRAGMA table_info(entries)")}
            if "entries" in tables
            else set()
        )
        if "allocation_group_id" not in entry_columns:
            if "entries" in tables:
                connection.execute(
                    "ALTER TABLE entries ADD COLUMN allocation_group_id INTEGER"
                )
        if "client_id" not in entry_columns:
            if "entries" in tables:
                connection.execute("ALTER TABLE entries ADD COLUMN client_id INTEGER")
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
    active = Column(Boolean, default=True)


class Fund(Base):
    __tablename__ = "funds"

    id = Column(Integer, primary_key=True)

    code = Column(
        String,
        unique=True,
        index=True,
        nullable=False,
    )

    name = Column(
        String,
        unique=True,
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


class Client(Base):
    __tablename__ = "clients"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    active = Column(Boolean, default=True, nullable=False)


class ProcessMaster(Base):
    __tablename__ = "processes"

    id = Column(Integer, primary_key=True)
    name = Column(String, unique=True, nullable=False)
    active = Column(Boolean, default=True, nullable=False)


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


migrate_existing_database()
Base.metadata.create_all(engine)


def db():
    s = Local()
    try:
        yield s
    finally:
        s.close()


get_db = db


class Login(BaseModel):
    username: str
    password: str


class FundIn(BaseModel):
    code: str
    name: str
    fund_type: str
    process_supported: str
    active: bool = True


class TaskIn(BaseModel):
    name: str
    process_supported: str = "ALL"
    active: bool = True


class ClientIn(BaseModel):
    name: str
    active: bool = True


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
        le=24,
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


class MasterIn(BaseModel):
    name: str
    code: str = ""
    active: bool = True


app = FastAPI(title="Timesheet POC v2")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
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
                session.query(Fund).filter(Fund.code == fund_data["code"]).first()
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
        "active": x.active,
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


@app.post("/api/login")
def login(v: Login, s: Session = Depends(db)):
    u = (
        s.query(User)
        .filter_by(username=v.username, password=v.password, active=True)
        .first()
    )
    if not u:
        raise HTTPException(401, "Invalid username or password")
    return ud(u)


@app.get("/api/users")
def users(s: Session = Depends(db)):
    return [ud(x) for x in s.query(User).all()]


@app.get("/api/funds")
def funds(s: Session = Depends(db)):
    return [
        {"id": x.id, "code": x.code, "name": x.name, "active": x.active}
        for x in s.query(Fund).all()
    ]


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
        }
        for task in tasks
    ]


@app.get("/api/entries")
def get_entries(
    user_id: int | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(Entry)

    if user_id:
        query = query.filter(Entry.user_id == user_id)

    entries = query.order_by(
        Entry.work_date.desc(),
        Entry.id.desc(),
    ).all()

    return [entry_to_dict(entry) for entry in entries]


def validate_entry_master_data(
    payload: EntryIn,
    db: Session,
):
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


@app.post("/api/entries")
def create_entry(
    payload: EntryIn,
    db: Session = Depends(get_db),
):
    validate_entry_master_data(
        payload,
        db,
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
):
    for payload_entry in payload.entries:
        validate_entry_master_data(payload_entry, db)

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
):
    entry = db.get(Entry, entry_id)

    if not entry:
        raise HTTPException(
            status_code=404,
            detail="Timesheet entry not found.",
        )

    validate_entry_master_data(
        payload,
        db,
    )

    for field, value in payload.model_dump().items():
        setattr(entry, field, value)

    db.commit()
    db.refresh(entry)

    return entry_to_dict(entry)


@app.get("/api/summary")
def summary(s: Session = Depends(db)):
    out = []
    for u in s.query(User).filter_by(role="USER").all():
        hrs = (
            s.query(func.coalesce(func.sum(Entry.total_hrs), 0))
            .filter_by(user_id=u.id)
            .scalar()
        )
        out.append(
            {
                "id": u.id,
                "employee": u.name,
                "process": u.process,
                "hours": round(hrs, 2),
                "capacity": 133 if u.name == "Manjula" else 147,
                "utilization": round(
                    hrs / (133 if u.name == "Manjula" else 147) * 100, 2
                ),
            }
        )
    return out


@app.post("/api/admin/{kind}")
def master_add(kind: str, v: MasterIn, s: Session = Depends(db)):
    x = (
        Fund(name=v.name, code=v.code, active=v.active)
        if kind == "funds"
        else Task(name=v.name, active=v.active)
    )
    s.add(x)
    s.commit()
    return {"ok": True}


@app.put("/api/admin/{kind}/{i}")
def master_edit(kind: str, i: int, v: MasterIn, s: Session = Depends(db)):
    x = s.get(Fund if kind == "funds" else Task, i)
    if not x:
        raise HTTPException(404, "Record not found")
    x.name = v.name
    x.active = v.active
    if kind == "funds":
        x.code = v.code
    s.commit()
    return {"ok": True}


@app.delete("/api/admin/{kind}/{i}")
def master_delete(kind: str, i: int, s: Session = Depends(db)):
    model = Fund if kind == "funds" else Task
    x = s.get(model, i)
    if not x:
        raise HTTPException(404, "Record not found")
    used = (
        s.query(Entry).filter(Entry.fund_id == i).count()
        if kind == "funds"
        else s.query(Entry).filter(Entry.task_id == i).count()
    )
    if used:
        raise HTTPException(
            400, "This record is used in a timesheet. Mark it inactive instead."
        )
    s.delete(x)
    s.commit()
    return {"ok": True}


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


@app.post("/api/admin/funds")
def create_fund(
    payload: FundIn,
    db: Session = Depends(get_db),
):
    duplicate = (
        db.query(Fund)
        .filter((Fund.code == payload.code) | (Fund.name == payload.name))
        .first()
    )

    if duplicate:
        raise HTTPException(
            status_code=400,
            detail="A Fund with the same ID or name already exists.",
        )

    fund = Fund(**payload.model_dump())

    db.add(fund)
    db.commit()
    db.refresh(fund)

    return fund_to_dict(fund)


@app.put("/api/admin/funds/{fund_id}")
def update_fund(
    fund_id: int,
    payload: FundIn,
    db: Session = Depends(get_db),
):
    fund = db.get(Fund, fund_id)

    if not fund:
        raise HTTPException(
            status_code=404,
            detail="Fund not found.",
        )

    duplicate = (
        db.query(Fund)
        .filter(
            Fund.id != fund_id,
            ((Fund.code == payload.code) | (Fund.name == payload.name)),
        )
        .first()
    )

    if duplicate:
        raise HTTPException(
            status_code=400,
            detail="Another Fund already uses this ID or name.",
        )

    for field, value in payload.model_dump().items():
        setattr(fund, field, value)

    db.commit()
    db.refresh(fund)

    return fund_to_dict(fund)


@app.delete("/api/admin/funds/{fund_id}")
def delete_fund(
    fund_id: int,
    db: Session = Depends(get_db),
):
    fund = db.get(Fund, fund_id)

    if not fund:
        raise HTTPException(
            status_code=404,
            detail="Fund not found.",
        )

    is_used = db.query(Entry).filter(Entry.fund_id == fund_id).first()

    if is_used:
        raise HTTPException(
            status_code=400,
            detail=(
                "This Fund is already used in a timesheet. "
                "Mark the Fund as inactive instead."
            ),
        )

    db.delete(fund)
    db.commit()

    return {"ok": True}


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
        }
        for client in query.order_by(Client.name).all()
    ]


@app.post("/api/admin/clients")
def create_client(
    payload: ClientIn,
    db: Session = Depends(get_db),
):
    existing = db.query(Client).filter(Client.name == payload.name).first()

    if existing:
        raise HTTPException(
            status_code=400,
            detail="Client already exists.",
        )

    client = Client(**payload.model_dump())

    db.add(client)
    db.commit()
    db.refresh(client)

    return {
        "id": client.id,
        "name": client.name,
        "active": client.active,
    }


@app.put("/api/admin/clients/{client_id}")
def update_client(
    client_id: int,
    payload: ClientIn,
    db: Session = Depends(get_db),
):
    client = db.get(Client, client_id)

    if not client:
        raise HTTPException(
            status_code=404,
            detail="Client not found.",
        )

    client.name = payload.name
    client.active = payload.active

    db.commit()
    db.refresh(client)

    return {
        "id": client.id,
        "name": client.name,
        "active": client.active,
    }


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
        }
        for process in query.order_by(ProcessMaster.name).all()
    ]


@app.post("/api/admin/processes")
def create_process(
    payload: ProcessIn,
    db: Session = Depends(get_db),
):
    process = ProcessMaster(**payload.model_dump())

    db.add(process)
    db.commit()
    db.refresh(process)

    return {
        "id": process.id,
        "name": process.name,
        "active": process.active,
    }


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
        }
        for group in query.order_by(AllocationGroup.name).all()
    ]


@app.post("/api/admin/allocation-groups")
def create_allocation_group(
    payload: AllocationGroupIn,
    db: Session = Depends(get_db),
):
    group = AllocationGroup(**payload.model_dump())

    db.add(group)
    db.commit()
    db.refresh(group)

    return {
        "id": group.id,
        "name": group.name,
        "process_supported": (group.process_supported),
        "active": group.active,
    }


@app.get("/api/reports/weekly-timesheet")
def weekly_timesheet_report(
    db: Session = Depends(get_db),
):
    employees = (
        db.query(User)
        .filter(
            User.role == "USER",
            User.active.is_(True),
        )
        .order_by(User.name)
        .all()
    )

    results = []

    for employee in employees:
        entries = db.query(Entry).filter(Entry.user_id == employee.id).all()

        recorded_hours = round(
            sum(float(entry.total_hrs) for entry in entries),
            2,
        )

        expected_hours = (
            133
            if employee.name
            in {
                "Manjula",
                "Govind",
            }
            else 147
        )

        task_summary_rows = (
            db.query(
                Task.name,
                func.sum(Entry.total_hrs),
            )
            .join(
                Entry,
                Entry.task_id == Task.id,
            )
            .filter(Entry.user_id == employee.id)
            .group_by(Task.name)
            .order_by(func.sum(Entry.total_hrs).desc())
            .all()
        )

        fund_summary_rows = (
            db.query(
                Fund.name,
                func.sum(Entry.total_hrs),
            )
            .join(
                Entry,
                Entry.fund_id == Fund.id,
            )
            .filter(Entry.user_id == employee.id)
            .group_by(Fund.name)
            .order_by(func.sum(Entry.total_hrs).desc())
            .all()
        )

        allocation_summary_rows = (
            db.query(
                AllocationGroup.name,
                func.sum(Entry.total_hrs),
            )
            .join(
                Entry,
                Entry.allocation_group_id == AllocationGroup.id,
            )
            .filter(Entry.user_id == employee.id)
            .group_by(AllocationGroup.name)
            .order_by(func.sum(Entry.total_hrs).desc())
            .all()
        )

        utilization = recorded_hours / expected_hours * 100 if expected_hours else 0

        results.append(
            {
                "employee_id": employee.id,
                "employee": employee.name,
                "process": employee.process,
                "expected_hours": expected_hours,
                "recorded_hours": recorded_hours,
                "extra_missing_hours": round(
                    recorded_hours - expected_hours,
                    2,
                ),
                "utilization": round(
                    utilization,
                    2,
                ),
                "task_level": [
                    {
                        "name": name,
                        "hours": round(
                            float(hours),
                            2,
                        ),
                    }
                    for name, hours in task_summary_rows
                ],
                "fund_level": [
                    {
                        "name": name,
                        "hours": round(
                            float(hours),
                            2,
                        ),
                    }
                    for name, hours in fund_summary_rows
                ],
                "allocation_level": [
                    {
                        "name": name,
                        "hours": round(
                            float(hours),
                            2,
                        ),
                    }
                    for name, hours in allocation_summary_rows
                ],
                "details": [entry_to_dict(entry) for entry in entries],
            }
        )

    return results


@app.get("/api/reports/weekly-utilization")
def weekly_utilization_report(
    db: Session = Depends(get_db),
):
    weekly_rows = weekly_timesheet_report(db)

    return [
        {
            "employee_id": row["employee_id"],
            "employee": row["employee"],
            "process": row["process"],
            "available_capacity": (row["expected_hours"]),
            "actual_hours": (row["recorded_hours"]),
            "missing_extra_hours": (row["extra_missing_hours"]),
            "utilization": row["utilization"],
            "status": (
                "ABOVE_CAPACITY"
                if row["utilization"] > 100
                else "ON_TRACK" if row["utilization"] >= 80 else "BELOW_CAPACITY"
            ),
        }
        for row in weekly_rows
    ]
