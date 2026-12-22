from typing import List, Optional
from pydantic import BaseModel, Field
from datetime import datetime

class DashboardCard(BaseModel):
    title: str
    amount: str
    background: str
    border: str
    icon: str
    percentage: str
    color: str
    number: str

class RecentOrder(BaseModel):
    id: str  # Display ID (e.g. truncated UUID or reference)
    name: str # Product name or customer name? Dashboard shows product name in table.
    status: str
    status_type: str # 'text-success', etc.
    quantity: int
    amount: str

class TransactionHistory(BaseModel):
    background: str
    icon: str
    title: str
    time: str
    amount: str
    percentage: str

class ChartData(BaseModel):
    categories: List[str]
    series: List[dict] # {name: str, data: List[number]}

class DashboardAlert(BaseModel):
    kind: str
    title: str
    detail: str
    count: int
    route: str

class DashboardAlert(BaseModel):
    kind: str
    title: str
    detail: str
    count: int
    route: str

class DashboardStats(BaseModel):
    cards: List[DashboardCard]
    recent_orders: List[RecentOrder]
    transactions: List[TransactionHistory]
    monthly_sales: ChartData
    income_overview: ChartData
    alerts: List[DashboardAlert] = Field(default_factory=list)
    alerts: List[DashboardAlert] = []


class DashboardHealth(BaseModel):
    backend_ok: bool
    db_ok: bool
    db_message: Optional[str] = None
    current_revision: Optional[str] = None
    expected_head: Optional[str] = None
    migration_up_to_date: Optional[bool] = None
    checked_at: datetime
