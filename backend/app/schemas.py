from pydantic import BaseModel, ConfigDict, Field
from datetime import date
from typing import Optional
class EntryIn(BaseModel):
    employee_id:int; work_date:date; hours:float=Field(gt=0); work_type:str; allocation_mode:str; fund_id:Optional[int]=None; allocation_group:Optional[str]=None; task_id:int; comments:str=''; process:str; week_start:date
class EmployeeIn(BaseModel):
    code:str; name:str; email:str=''; role:str='USER'; process:str; daily_capacity:float=8; active:bool=True
class FundIn(BaseModel):
    code:str; name:str; fund_type:str; process:str; active:bool=True
class TaskIn(BaseModel):
    name:str; process:str; active:bool=True
