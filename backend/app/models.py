from sqlalchemy import Column, Integer, String, Float, Boolean, Date, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from .database import Base
class Employee(Base):
    __tablename__='employees'; id=Column(Integer,primary_key=True); code=Column(String,unique=True,index=True); name=Column(String); email=Column(String); role=Column(String,default='USER'); process=Column(String); daily_capacity=Column(Float,default=7); active=Column(Boolean,default=True)
class Fund(Base):
    __tablename__='funds'; id=Column(Integer,primary_key=True); code=Column(String,unique=True); name=Column(String); fund_type=Column(String); process=Column(String); active=Column(Boolean,default=True)
class Task(Base):
    __tablename__='tasks'; id=Column(Integer,primary_key=True); name=Column(String,unique=True); process=Column(String); active=Column(Boolean,default=True)
class Entry(Base):
    __tablename__='entries'; id=Column(Integer,primary_key=True); employee_id=Column(Integer,ForeignKey('employees.id')); work_date=Column(Date); hours=Column(Float); work_type=Column(String); allocation_mode=Column(String); fund_id=Column(Integer,ForeignKey('funds.id'),nullable=True); allocation_group=Column(String,nullable=True); task_id=Column(Integer,ForeignKey('tasks.id')); comments=Column(String,default=''); process=Column(String); week_start=Column(Date); created_at=Column(DateTime,default=datetime.utcnow); employee=relationship('Employee'); fund=relationship('Fund'); task=relationship('Task')
