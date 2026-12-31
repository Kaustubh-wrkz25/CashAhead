"""Pydantic v2 API contracts for CashAhead."""

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class StoreSummary(BaseModel):
    id: str
    name: str
    city: str
    category: str
    opening_cash: float
    safety_buffer: float
    currency: str
    active_dataset_name: str
    transaction_count: int


class StoreUpdateRequest(BaseModel):
    opening_cash: Optional[float] = Field(None, ge=0)
    safety_buffer: Optional[float] = Field(None, ge=0)
    name: Optional[str] = None


class ScenarioParams(BaseModel):
    store_id: str = "MH-PUNE-01"
    horizon_days: int = Field(30, ge=7, le=90)
    stock_purchase_amount: float = Field(200_000.0, ge=0, le=5_000_000)
    safety_buffer: Optional[float] = Field(None, ge=0)
    opening_cash: Optional[float] = Field(None, ge=0)
    sales_drop_pct: float = Field(0.0, ge=0.0, le=60.0)
    receivable_delay_days: int = Field(0, ge=0, le=30)
    include_predicted_daily: bool = False
    allow_split: bool = True
    max_delay_days: int = Field(30, ge=1, le=90)
    min_tranche_amount: float = Field(25_000.0, ge=0)
    supplier_credit_term_days: int = Field(0, ge=0, le=45)
    mode: Literal["pitch_demo", "full_retail"] = "pitch_demo"


class PurchaseTranche(BaseModel):
    day: int
    date: str
    amount: float
    reason: str


class LedgerDay(BaseModel):
    day: int
    date: str
    opening: float
    receipts: float
    payments: float
    stock_outflow: float
    closing: float
    closing_p10: Optional[float] = None
    closing_p90: Optional[float] = None
    buffer_gap: float
    is_breach: bool
    events: List[Dict[str, Any]] = Field(default_factory=list)
    anomaly_count: int = 0


class OptimiserPlan(BaseModel):
    code: Literal["PLAN_A", "PLAN_B", "PLAN_C"]
    label: str
    subtitle: str
    feasible: bool
    solver_status: str
    lowest_cash: float
    lowest_cash_day: int
    breach_days: int
    breach_start_day: Optional[int]
    breach_end_day: Optional[int]
    disruption_score: float
    score_formula: str
    schedule: List[PurchaseTranche]
    daily_ledger: List[LedgerDay]
    month_end_cash: float
    recommendation_note: str


class OptimisationResponse(BaseModel):
    store_id: str
    horizon_days: int
    opening_cash: float
    safety_buffer: float
    stock_purchase_amount: float
    solver_engine: str
    solve_time_ms: float
    objective: str
    constraints: List[str]
    dues_next_10_days: float
    first_breach_window: Optional[str]
    selected_recommended_code: str
    plans: List[OptimiserPlan]
    anomalies: List[Dict[str, Any]]
    forecast_meta: Dict[str, Any]


class DecisionApprovalRequest(BaseModel):
    store_id: str = "MH-PUNE-01"
    plan_code: str
    plan_title: str
    action: Literal["accepted", "edited", "rejected"]
    purchase_amount: float
    schedule: List[PurchaseTranche]
    lowest_cash: float
    disruption_score: float
    owner_note: Optional[str] = ""
    approved_by: str = "Uday Kolse (Owner)"


class CopilotRequest(BaseModel):
    store_id: str = "MH-PUNE-01"
    message: str
    scenario: ScenarioParams


class CopilotToolTrace(BaseModel):
    tool: str
    args: Dict[str, Any]
    summary: str
    latency_ms: float


class CopilotResponse(BaseModel):
    answer: str
    mode: str  # "tool_grounded_local" | "llm_enhanced"
    confidence: str
    suggested_plan_code: Optional[str] = None
    tool_traces: List[CopilotToolTrace]
    key_figures: List[Dict[str, str]]
    follow_up_prompts: List[str]
