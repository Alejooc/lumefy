from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.accounting import AccountType, JournalEntryStatus


class AccountIn(BaseModel):
    code: str = Field(min_length=1)
    name: str = Field(min_length=1)
    account_type: AccountType


class AccountOut(AccountIn):
    id: UUID
    model_config = {"from_attributes": True}


class JournalLineIn(BaseModel):
    account_id: UUID
    debit: float = Field(default=0, ge=0, allow_inf_nan=False)
    credit: float = Field(default=0, ge=0, allow_inf_nan=False)


class JournalLineOut(JournalLineIn):
    model_config = {"from_attributes": True}


class JournalIn(BaseModel):
    reference: Optional[str] = None
    memo: Optional[str] = None
    lines: List[JournalLineIn]


class JournalOut(JournalIn):
    id: UUID
    status: JournalEntryStatus
    lines: List[JournalLineOut]
    model_config = {"from_attributes": True}
