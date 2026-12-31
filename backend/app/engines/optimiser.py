"""Real PuLP MILP Least-Disruption Optimiser + Multi-Scenario Cash Simulator."""

import time
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple

import pulp

from app.engines.ledger import build_daily_ledger


def _solve_milp_purchase(
    opening_cash: float,
    safety_buffer: float,
    horizon_days: int,
    purchase_amount: float,
    base_receipts: Dict[int, float],
    base_payments: Dict[int, float],
    allow_split: bool = True,
    max_delay_days: int = 30,
    min_tranche: float = 25_000.0,
    credit_term_days: int = 0,
    max_tranches: int = 3,
) -> Tuple[str, Dict[int, float], List[Dict[str, Any]], float]:
    """Solve MILP using PuLP CBC:

        min  sum_t ( (t / 100000) * x_t )      [₹ Lakh delayed × Days delayed]
        s.t. sum_t x_t == purchase_amount
             cash[d] >= safety_buffer          for all d in 0..horizon_days
             x_t <= purchase_amount * y_t      (binary placement indicator)
             x_t >= min_tranche * y_t          (avoid impractical micro-orders)
             sum_t y_t <= max_tranches         (or == 1 when allow_split=False)

    Note: Cash outflow for order placed on day `t` hits the ledger on `min(horizon_days, t + credit_term_days)`.
    """
    if purchase_amount <= 1e-6:
        return "Optimal (No Order)", {}, [], 0.0

    days = list(range(min(max_delay_days, horizon_days) + 1))

    # Precompute cumulative net cash BEFORE stock purchase for every day d
    cum_net: Dict[int, float] = {}
    running = float(opening_cash)
    for d in range(horizon_days + 1):
        running += float(base_receipts.get(d, 0.0)) - float(base_payments.get(d, 0.0))
        cum_net[d] = running

    prob = pulp.LpProblem("CashAhead_Least_Disruption_MILP", pulp.LpMinimize)

    # Order placement decision variables x[t] (in INR) and binary y[t]
    x = {t: pulp.LpVariable(f"order_day_{t}", lowBound=0, upBound=purchase_amount, cat="Continuous") for t in days}
    y = {t: pulp.LpVariable(f"use_day_{t}", cat="Binary") for t in days}

    # Objective: minimize disruption score = sum( (₹ in lakhs delayed) * days delayed )
    # Small epsilon tie-breaker on sum(y) so fewer splits win when disruption scores tie.
    prob += (
        pulp.lpSum([(t * x[t] / 100_000.0) + (0.001 * y[t]) for t in days]),
        "Minimize_Disruption_Score",
    )

    # Fulfill full purchase requirement
    prob += (pulp.lpSum([x[t] for t in days]) == purchase_amount, "Full_Purchase_Required")

    # Linking + practical tranche size constraints
    effective_min = min(min_tranche, purchase_amount)
    for t in days:
        prob += (x[t] <= purchase_amount * y[t], f"Link_Upper_{t}")
        if effective_min > 0:
            prob += (x[t] >= effective_min * y[t], f"Link_Lower_{t}")

    if allow_split:
        prob += (pulp.lpSum([y[t] for t in days]) <= max_tranches, "Max_Splits")
    else:
        prob += (pulp.lpSum([y[t] for t in days]) == 1, "Single_Order_Only")

    # Daily safety buffer constraints (respecting supplier credit terms)
    for d in range(horizon_days + 1):
        # Orders whose cash leaves on or before day `d`
        due_vars = [x[t] for t in days if min(horizon_days, t + credit_term_days) <= d]
        if due_vars:
            prob += (cum_net[d] - pulp.lpSum(due_vars) >= safety_buffer, f"Safety_Buffer_Day_{d}")

    solver = pulp.PULP_CBC_CMD(msg=False, timeLimit=5)
    status_code = prob.solve(solver)
    status_str = pulp.LpStatus.get(status_code, "Unknown")

    if status_str != "Optimal":
        return status_str, {}, [], float("inf")

    schedule_map: Dict[int, float] = {}
    tranches: List[Dict[str, Any]] = []
    score = 0.0
    for t in days:
        val = round(float(pulp.value(x[t]) or 0.0), 0)
        if val >= 1.0:
            # Map placement day to cash outflow day considering supplier credit term
            outflow_day = min(horizon_days, t + credit_term_days)
            schedule_map[outflow_day] = schedule_map.get(outflow_day, 0.0) + val
            score += (val / 100_000.0) * t
            tranches.append({"order_day": t, "cash_day": outflow_day, "amount": val})

    # Correct tiny rounding drift to match exact purchase_amount
    total_alloc = sum(item["amount"] for item in tranches)
    if tranches and abs(total_alloc - purchase_amount) > 0:
        diff = round(purchase_amount - total_alloc, 0)
        tranches[0]["amount"] += diff
        cd = tranches[0]["cash_day"]
        schedule_map[cd] = schedule_map.get(cd, 0.0) + diff

    return "Optimal", schedule_map, tranches, round(score, 2)


def _format_tranches(tranches: List[Dict[str, Any]], anchor_date: str, credit_term_days: int) -> List[Dict[str, Any]]:
    anchor = datetime.strptime(anchor_date, "%Y-%m-%d").date()
    formatted = []
    for item in tranches:
        order_day = int(item["order_day"])
        cash_day = int(item["cash_day"])
        dt = (anchor + timedelta(days=order_day)).isoformat()
        if order_day == 0:
            reason = (
                f"Placed today (cash leaves Day {cash_day} on Net-{credit_term_days})"
                if credit_term_days > 0
                else "Safe immediate order while protecting buffer"
            )
        else:
            reason = (
                f"Deferred to Day {order_day} (after receivables / dues clear)"
                if credit_term_days == 0
                else f"Order Day {order_day}, cash leaves Day {cash_day} (Net-{credit_term_days})"
            )
        formatted.append(
            {
                "day": order_day,
                "date": dt,
                "amount": float(item["amount"]),
                "reason": reason,
            }
        )
    return formatted


def _breach_window_text(ledger_res: Dict[str, Any]) -> Optional[str]:
    if ledger_res["breach_days"] == 0:
        return None
    s = ledger_res["breach_start_day"]
    e = ledger_res["breach_end_day"]
    return f"Day {s}" if s == e else f"Day {s} → Day {e}"


def run_optimisation_suite(
    store_id: str,
    opening_cash: float,
    safety_buffer: float,
    horizon_days: int,
    purchase_amount: float,
    base_receipts: Dict[int, float],
    base_payments: Dict[int, float],
    events_by_day: Dict[int, List[Dict[str, Any]]],
    spread_by_day: Optional[Dict[int, float]],
    anchor_date: str = "2027-01-01",
    allow_split: bool = True,
    max_delay_days: int = 30,
    min_tranche_amount: float = 25_000.0,
    supplier_credit_term_days: int = 0,
) -> Dict[str, Any]:
    """Compare Plan A (All Today), Plan B (PuLP MILP Optimal Split), and Plan C (Single Delayed Order)."""
    t0 = time.perf_counter()

    # Plan A: Buy entire stock today (cash hits Day 0 + credit term)
    plan_a_cash_day = min(horizon_days, supplier_credit_term_days)
    plan_a_map = {plan_a_cash_day: purchase_amount} if purchase_amount > 0 else {}
    plan_a_tranches = [{"order_day": 0, "cash_day": plan_a_cash_day, "amount": purchase_amount}] if purchase_amount > 0 else []
    ledger_a = build_daily_ledger(
        opening_cash, safety_buffer, horizon_days, base_receipts, base_payments,
        plan_a_map, events_by_day, anchor_date, spread_by_day,
    )
    score_a = round((purchase_amount / 100_000.0) * 0, 2)
    plan_a = {
        "code": "PLAN_A",
        "label": "Buy All Today",
        "subtitle": f"Full ₹{purchase_amount / 100_000:.2f}L order on Day 0",
        "feasible": ledger_a["feasible"],
        "solver_status": "Feasible" if ledger_a["feasible"] else "Breaks Buffer",
        "lowest_cash": ledger_a["lowest_cash"],
        "lowest_cash_day": ledger_a["lowest_cash_day"],
        "breach_days": ledger_a["breach_days"],
        "breach_start_day": ledger_a["breach_start_day"],
        "breach_end_day": ledger_a["breach_end_day"],
        "disruption_score": 0.0 if ledger_a["feasible"] else score_a,
        "score_formula": "0 (no delay, but buffer breached)" if not ledger_a["feasible"] else "0 × 0 = 0 (safe)",
        "schedule": _format_tranches(plan_a_tranches, anchor_date, supplier_credit_term_days),
        "daily_ledger": ledger_a["rows"],
        "month_end_cash": ledger_a["month_end_cash"],
        "recommendation_note": (
            f"Safe to buy immediately! Lowest cash remains ₹{ledger_a['lowest_cash']:,.0f}."
            if ledger_a["feasible"]
            else f"Buffer breached for {ledger_a['breach_days']} day(s) ({_breach_window_text(ledger_a)}). Lowest cash hits ₹{ledger_a['lowest_cash']:,.0f}."
        ),
    }

    # Plan B: PuLP MILP Optimal Split Order
    status_b, map_b, tranches_b, score_b = _solve_milp_purchase(
        opening_cash=opening_cash,
        safety_buffer=safety_buffer,
        horizon_days=horizon_days,
        purchase_amount=purchase_amount,
        base_receipts=base_receipts,
        base_payments=base_payments,
        allow_split=allow_split,
        max_delay_days=max_delay_days,
        min_tranche=min_tranche_amount,
        credit_term_days=supplier_credit_term_days,
        max_tranches=3,
    )
    if status_b == "Optimal":
        ledger_b = build_daily_ledger(
            opening_cash, safety_buffer, horizon_days, base_receipts, base_payments,
            map_b, events_by_day, anchor_date, spread_by_day,
        )
        formula_parts = [f"{tr['amount'] / 100_000:.2f}L×{tr['order_day']}d" for tr in tranches_b if tr["order_day"] > 0]
        score_formula_b = " + ".join(formula_parts) + f" = {score_b:g}" if formula_parts else "0 (all safe today)"
        split_summary = " + ".join([f"₹{tr['amount'] / 100_000:.2f}L (D{tr['order_day']})" for tr in tranches_b])
        plan_b = {
            "code": "PLAN_B",
            "label": "MILP Optimal Split",
            "subtitle": split_summary if split_summary else "No order required",
            "feasible": ledger_b["feasible"],
            "solver_status": "Optimal (CBC)",
            "lowest_cash": ledger_b["lowest_cash"],
            "lowest_cash_day": ledger_b["lowest_cash_day"],
            "breach_days": ledger_b["breach_days"],
            "breach_start_day": ledger_b["breach_start_day"],
            "breach_end_day": ledger_b["breach_end_day"],
            "disruption_score": score_b,
            "score_formula": score_formula_b,
            "schedule": _format_tranches(tranches_b, anchor_date, supplier_credit_term_days),
            "daily_ledger": ledger_b["rows"],
            "month_end_cash": ledger_b["month_end_cash"],
            "recommendation_note": (
                f"Least-disruption feasible plan found by PuLP CBC. Keeps cash ≥ ₹{safety_buffer:,.0f} every day."
            ),
        }
    else:
        # Infeasible within horizon (e.g. severe sales drop): fall back to placing on final day for comparison
        fallback_day = min(max_delay_days, horizon_days)
        fallback_map = {fallback_day: purchase_amount} if purchase_amount > 0 else {}
        fallback_tranches = [{"order_day": fallback_day, "cash_day": fallback_day, "amount": purchase_amount}]
        ledger_b = build_daily_ledger(
            opening_cash, safety_buffer, horizon_days, base_receipts, base_payments,
            fallback_map, events_by_day, anchor_date, spread_by_day,
        )
        plan_b = {
            "code": "PLAN_B",
            "label": "MILP Optimal Split",
            "subtitle": f"Infeasible within {horizon_days}d at ₹{safety_buffer / 100_000:.2f}L buffer",
            "feasible": False,
            "solver_status": f"Infeasible ({status_b})",
            "lowest_cash": ledger_b["lowest_cash"],
            "lowest_cash_day": ledger_b["lowest_cash_day"],
            "breach_days": ledger_b["breach_days"],
            "breach_start_day": ledger_b["breach_start_day"],
            "breach_end_day": ledger_b["breach_end_day"],
            "disruption_score": round((purchase_amount / 100_000.0) * fallback_day, 2),
            "score_formula": "No split satisfies buffer — lower order, negotiate credit, or extend horizon",
            "schedule": _format_tranches(fallback_tranches, anchor_date, supplier_credit_term_days),
            "daily_ledger": ledger_b["rows"],
            "month_end_cash": ledger_b["month_end_cash"],
            "recommendation_note": (
                "Under this stress scenario, even deferring the order fails to keep cash above the safety buffer. "
                "Consider reducing order size or negotiating supplier Net-15/Net-30 credit."
            ),
        }

    # Plan C: Single Delayed Order (No Split — earliest feasible single day via MILP)
    status_c, map_c, tranches_c, score_c = _solve_milp_purchase(
        opening_cash=opening_cash,
        safety_buffer=safety_buffer,
        horizon_days=horizon_days,
        purchase_amount=purchase_amount,
        base_receipts=base_receipts,
        base_payments=base_payments,
        allow_split=False,
        max_delay_days=max_delay_days,
        min_tranche=0,
        credit_term_days=supplier_credit_term_days,
        max_tranches=1,
    )
    if status_c == "Optimal" and tranches_c:
        delay_d = tranches_c[0]["order_day"]
        # If Plan A already works, Plan C shows a conservative single-delay comparison at Day 20 (or horizon/2)
        if delay_d == 0 and ledger_a["feasible"] and horizon_days >= 20:
            delay_d = 20
            cash_d = min(horizon_days, delay_d + supplier_credit_term_days)
            map_c = {cash_d: purchase_amount}
            tranches_c = [{"order_day": delay_d, "cash_day": cash_d, "amount": purchase_amount}]
            score_c = round((purchase_amount / 100_000.0) * delay_d, 2)
        ledger_c = build_daily_ledger(
            opening_cash, safety_buffer, horizon_days, base_receipts, base_payments,
            map_c, events_by_day, anchor_date, spread_by_day,
        )
        plan_c = {
            "code": "PLAN_C",
            "label": "Delay Entire Order",
            "subtitle": f"Single ₹{purchase_amount / 100_000:.2f}L order on Day {delay_d}",
            "feasible": ledger_c["feasible"],
            "solver_status": "Feasible (No Split)",
            "lowest_cash": ledger_c["lowest_cash"],
            "lowest_cash_day": ledger_c["lowest_cash_day"],
            "breach_days": ledger_c["breach_days"],
            "breach_start_day": ledger_c["breach_start_day"],
            "breach_end_day": ledger_c["breach_end_day"],
            "disruption_score": score_c,
            "score_formula": f"{purchase_amount / 100_000:.2f}L × {delay_d}d = {score_c:g}",
            "schedule": _format_tranches(tranches_c, anchor_date, supplier_credit_term_days),
            "daily_ledger": ledger_c["rows"],
            "month_end_cash": ledger_c["month_end_cash"],
            "recommendation_note": (
                f"Avoids splitting the invoice, but carries {score_c / max(score_b, 1):.1f}× the disruption score of Plan B."
                if status_b == "Optimal" and score_b > 0 and score_c > score_b
                else f"Conservative single-order option placed on Day {delay_d}."
            ),
        }
    else:
        fallback_day = min(max_delay_days, horizon_days)
        fallback_map = {fallback_day: purchase_amount} if purchase_amount > 0 else {}
        fallback_tranches = [{"order_day": fallback_day, "cash_day": fallback_day, "amount": purchase_amount}]
        ledger_c = build_daily_ledger(
            opening_cash, safety_buffer, horizon_days, base_receipts, base_payments,
            fallback_map, events_by_day, anchor_date, spread_by_day,
        )
        plan_c = {
            "code": "PLAN_C",
            "label": "Delay Entire Order",
            "subtitle": f"Defer full order to Day {fallback_day}",
            "feasible": ledger_c["feasible"],
            "solver_status": "Infeasible",
            "lowest_cash": ledger_c["lowest_cash"],
            "lowest_cash_day": ledger_c["lowest_cash_day"],
            "breach_days": ledger_c["breach_days"],
            "breach_start_day": ledger_c["breach_start_day"],
            "breach_end_day": ledger_c["breach_end_day"],
            "disruption_score": round((purchase_amount / 100_000.0) * fallback_day, 2),
            "score_formula": f"{purchase_amount / 100_000:.2f}L × {fallback_day}d (still breaches)",
            "schedule": _format_tranches(fallback_tranches, anchor_date, supplier_credit_term_days),
            "daily_ledger": ledger_c["rows"],
            "month_end_cash": ledger_c["month_end_cash"],
            "recommendation_note": "Full deferral still hits cash pressure; split or reduce order.",
        }

    dues_10 = sum(float(base_payments.get(d, 0.0)) for d in range(0, min(11, horizon_days + 1)))
    recommended = "PLAN_A" if plan_a["feasible"] else ("PLAN_B" if plan_b["feasible"] else "PLAN_C")
    solve_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "store_id": store_id,
        "horizon_days": horizon_days,
        "opening_cash": round(opening_cash, 2),
        "safety_buffer": round(safety_buffer, 2),
        "stock_purchase_amount": round(purchase_amount, 2),
        "solver_engine": "PuLP 2.x + CBC MILP Solver",
        "solve_time_ms": solve_ms,
        "objective": "min Σ (₹_Lakhs_Delayed × Days_Delayed)",
        "constraints": [
            f"Σ x[t] == ₹{purchase_amount:,.0f} (Full order fulfilled)",
            f"Cash[d] ≥ ₹{safety_buffer:,.0f} ∀ d ∈ [0..{horizon_days}] (Safety buffer)",
            f"Max splits ≤ 3, min tranche ₹{min_tranche_amount:,.0f}" if allow_split else "Single order (no split)",
            f"Supplier credit term: Net-{supplier_credit_term_days} days",
        ],
        "dues_next_10_days": round(dues_10, 2),
        "first_breach_window": _breach_window_text(ledger_a),
        "selected_recommended_code": recommended,
        "plans": [plan_a, plan_b, plan_c],
    }
