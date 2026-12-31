"""Deterministic daily cash ledger engine: Opening + Receipts - Payments = Closing."""

from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional


def build_daily_ledger(
    opening_cash: float,
    safety_buffer: float,
    horizon_days: int,
    base_receipts: Dict[int, float],
    base_payments: Dict[int, float],
    stock_schedule: Dict[int, float],
    events_by_day: Dict[int, List[Dict[str, Any]]],
    anchor_date: str = "2027-01-01",
    spread_by_day: Optional[Dict[int, float]] = None,
) -> Dict[str, Any]:
    """Compute exact running cash balance for every day in [0..horizon_days]."""
    anchor = datetime.strptime(anchor_date, "%Y-%m-%d").date()
    balance = float(opening_cash)
    rows: List[Dict[str, Any]] = []

    lowest_cash = balance
    lowest_day = 0
    breach_days = 0
    breach_start: Optional[int] = None
    breach_end: Optional[int] = None

    for day in range(horizon_days + 1):
        day_date = (anchor + timedelta(days=day)).isoformat()
        opening = round(balance, 2)
        receipts = round(float(base_receipts.get(day, 0.0)), 2)
        payments = round(float(base_payments.get(day, 0.0)), 2)
        stock_out = round(float(stock_schedule.get(day, 0.0)), 2)

        closing = round(opening + receipts - payments - stock_out, 2)
        balance = closing

        spread = float(spread_by_day.get(day, 0.0)) if spread_by_day else 0.0
        closing_p10 = round(closing - spread, 2) if spread > 0 else round(closing, 2)
        closing_p90 = round(closing + spread, 2) if spread > 0 else round(closing, 2)

        buffer_gap = round(closing - safety_buffer, 2)
        is_breach = closing < safety_buffer - 1e-6

        if closing < lowest_cash - 1e-6:
            lowest_cash = closing
            lowest_day = day

        if is_breach:
            breach_days += 1
            if breach_start is None:
                breach_start = day
            breach_end = day

        day_events = list(events_by_day.get(day, []))
        if stock_out > 0:
            day_events.append(
                {
                    "category": "Stock Purchase",
                    "tx_type": "outflow",
                    "counterparty": "Wholesale Inventory Order",
                    "amount": stock_out,
                    "source": "decision_plan",
                }
            )

        anomaly_count = sum(1 for e in day_events if e.get("is_anomaly"))

        rows.append(
            {
                "day": day,
                "date": day_date,
                "opening": opening,
                "receipts": receipts,
                "payments": payments,
                "stock_outflow": stock_out,
                "closing": closing,
                "closing_p10": closing_p10,
                "closing_p90": closing_p90,
                "buffer_gap": buffer_gap,
                "is_breach": is_breach,
                "events": day_events,
                "anomaly_count": anomaly_count,
            }
        )

    return {
        "rows": rows,
        "lowest_cash": round(lowest_cash, 2),
        "lowest_cash_day": lowest_day,
        "breach_days": breach_days,
        "breach_start_day": breach_start,
        "breach_end_day": breach_end,
        "month_end_cash": rows[-1]["closing"] if rows else opening_cash,
        "feasible": breach_days == 0,
    }
