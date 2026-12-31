"""CashAhead FastAPI Backend — Retail Financial Intelligence & Decision Optimisation.

Run locally:
    uvicorn app.main:app --reload --port 8000
OpenAPI Docs:
    http://localhost:8000/docs
"""

import io
import json
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Tuple

import pandas as pd
from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session

from app.config import CORS_ORIGINS, DATA_DIR, DEFAULT_STORE_ID
from app.db import (
    DecisionAudit,
    IngestionLog,
    SessionLocal,
    Store,
    Transaction,
    get_db,
    init_db,
)
from app.engines.anomaly import detect_anomalies
from app.engines.copilot import answer_copilot_query
from app.engines.data_pipeline import ingest_file
from app.engines.forecast import run_forecast_engine
from app.engines.optimiser import run_optimisation_suite
from app.schemas import (
    CopilotRequest,
    DecisionApprovalRequest,
    ScenarioParams,
    StoreSummary,
    StoreUpdateRequest,
)
from app.seed import ANCHOR_DATE, export_sample_csv, generate_synthetic_retail_rows, seed_database


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_database(db)
    yield


app = FastAPI(
    title="CashAhead API — Retail Financial Intelligence",
    description=(
        "Production-grade hackathon backend built by Team ChadCoders (VishwaNova 2.0, MIT-WPU). "
        "Combines Pandas/NumPy hygiene pipelines, Holt-Winters time-series forecasting, "
        "Robust Z-Score anomaly detection, deterministic daily cash ledgers, and "
        "PuLP CBC Mixed-Integer Linear Programming (MILP) least-disruption optimisation."
    ),
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_store_or_404(db: Session, store_id: str) -> Store:
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        raise HTTPException(status_code=404, detail=f"Store '{store_id}' not found.")
    return store


def _tx_to_dict(tx: Transaction) -> Dict[str, Any]:
    return {
        "id": tx.id,
        "store_id": tx.store_id,
        "tx_date": tx.tx_date,
        "day_offset": tx.day_offset,
        "tx_type": tx.tx_type,
        "category": tx.category,
        "amount": tx.amount,
        "counterparty": tx.counterparty,
        "status": tx.status,
        "is_fixed_due": tx.is_fixed_due,
        "source_file": tx.source_file,
        "notes": tx.notes or "",
    }


def _assemble_cash_inputs(
    db: Session,
    store: Store,
    params: ScenarioParams,
) -> Tuple[Dict[int, float], Dict[int, float], Dict[int, List[Dict[str, Any]]], Dict[str, Any], List[Dict[str, Any]]]:
    """Assemble forward daily receipts, payments, annotated events, forecast metadata, and anomalies."""
    all_tx = (
        db.query(Transaction)
        .filter(Transaction.store_id == store.id)
        .order_by(Transaction.tx_date.asc())
        .all()
    )
    tx_dicts = [_tx_to_dict(t) for t in all_tx]
    history = [t for t in tx_dicts if t["day_offset"] < 0 or t["status"] == "actual"]
    scheduled = [t for t in tx_dicts if t["day_offset"] >= 0 and t["status"] != "actual"]

    anomalies = detect_anomalies(tx_dicts)
    anomaly_keys = {(a["date"], a["category"], round(a["amount"], 0)) for a in anomalies}

    # Always run forecasting engine on history so UI can display MAE backtest & P10-P90 bands
    forecast_meta = run_forecast_engine(
        history_records=history,
        horizon_days=params.horizon_days,
        sales_drop_pct=params.sales_drop_pct,
    )

    base_receipts: Dict[int, float] = {d: 0.0 for d in range(params.horizon_days + 1)}
    base_payments: Dict[int, float] = {d: 0.0 for d in range(params.horizon_days + 1)}
    events_by_day: Dict[int, List[Dict[str, Any]]] = {d: [] for d in range(params.horizon_days + 1)}

    for tx in scheduled:
        day = int(tx["day_offset"])
        amt = float(tx["amount"])
        # Apply receivable delay stress to scheduled customer inflows
        if tx["tx_type"] == "inflow" and params.receivable_delay_days > 0:
            shifted_day = day + params.receivable_delay_days
            note = f"Delayed +{params.receivable_delay_days}d from Day {day}"
            day = shifted_day
        else:
            note = tx["notes"]

        if day < 0 or day > params.horizon_days:
            continue

        # Apply sales drop stress to non-fixed inflows in full retail mode
        is_anom = (tx["tx_date"], tx["category"], round(amt, 0)) in anomaly_keys
        ev = {
            "category": tx["category"],
            "tx_type": tx["tx_type"],
            "counterparty": tx["counterparty"],
            "amount": amt,
            "is_fixed_due": tx["is_fixed_due"],
            "is_anomaly": is_anom,
            "note": note,
            "source": "scheduled",
        }
        if tx["tx_type"] == "inflow":
            base_receipts[day] = base_receipts.get(day, 0.0) + amt
        else:
            base_payments[day] = base_payments.get(day, 0.0) + amt
        events_by_day[day].append(ev)

    # Optionally layer Holt-Winters predicted daily POS sales & OpEx on top of fixed scheduled dues
    if params.include_predicted_daily or params.mode == "full_retail":
        in_fc = forecast_meta["daily_inflow_forecast"]
        out_fc = forecast_meta["daily_outflow_forecast"]
        for d in range(1, params.horizon_days + 1):
            pred_in = float(in_fc.get(d, 0.0))
            pred_out = float(out_fc.get(d, 0.0))
            if pred_in > 0:
                base_receipts[d] = base_receipts.get(d, 0.0) + pred_in
                events_by_day[d].append(
                    {
                        "category": "Predicted POS Sales",
                        "tx_type": "inflow",
                        "counterparty": "Holt-Winters Forecast",
                        "amount": pred_in,
                        "is_anomaly": False,
                        "source": "ml_forecast",
                    }
                )
            if pred_out > 0:
                base_payments[d] = base_payments.get(d, 0.0) + pred_out
                events_by_day[d].append(
                    {
                        "category": "Predicted Store OpEx",
                        "tx_type": "outflow",
                        "counterparty": "Holt-Winters Forecast",
                        "amount": pred_out,
                        "is_anomaly": False,
                        "source": "ml_forecast",
                    }
                )
    elif params.sales_drop_pct > 0:
        # In pure pitch_demo mode, if user tests sales drop %, simulate an explicit daily impact warning
        daily_baseline = 12_000.0
        drag = round(daily_baseline * (params.sales_drop_pct / 100.0), 0)
        for d in range(1, params.horizon_days + 1):
            base_payments[d] = base_payments.get(d, 0.0) + drag
            events_by_day[d].append(
                {
                    "category": f"Sales Drop Drag (−{params.sales_drop_pct:g}%)",
                    "tx_type": "outflow",
                    "counterparty": "Demand Stress Test",
                    "amount": drag,
                    "is_anomaly": False,
                    "source": "stress",
                }
            )

    return base_receipts, base_payments, events_by_day, forecast_meta, anomalies


@app.get("/api/v1/health", tags=["System"])
def health_check(db: Session = Depends(get_db)):
    store_count = db.query(Store).count()
    tx_count = db.query(Transaction).count()
    return {
        "status": "ok",
        "service": "CashAhead Retail Financial Intelligence",
        "version": "2.0.0",
        "engines": {
            "optimiser": "PuLP + CBC MILP Solver",
            "forecasting": "statsmodels Holt-Winters + Seasonal Naive MAE Gate",
            "anomaly": "Robust Z-Score (Median + MAD)",
            "data_pipeline": "Pandas + NumPy + OpenPyXL",
            "database": "SQLAlchemy (SQLite local / PostgreSQL-ready)",
        },
        "stores": store_count,
        "transactions": tx_count,
    }


@app.get("/api/v1/stores", response_model=List[StoreSummary], tags=["Stores"])
def list_stores(db: Session = Depends(get_db)):
    stores = db.query(Store).order_by(Store.id.asc()).all()
    results = []
    for s in stores:
        cnt = db.query(Transaction).filter(Transaction.store_id == s.id).count()
        results.append(
            StoreSummary(
                id=s.id,
                name=s.name,
                city=s.city,
                category=s.category,
                opening_cash=s.opening_cash,
                safety_buffer=s.safety_buffer,
                currency=s.currency,
                active_dataset_name=s.active_dataset_name,
                transaction_count=cnt,
            )
        )
    return results


@app.patch("/api/v1/stores/{store_id}", response_model=StoreSummary, tags=["Stores"])
def update_store(store_id: str, payload: StoreUpdateRequest, db: Session = Depends(get_db)):
    store = _get_store_or_404(db, store_id)
    if payload.opening_cash is not None:
        store.opening_cash = payload.opening_cash
    if payload.safety_buffer is not None:
        store.safety_buffer = payload.safety_buffer
    if payload.name:
        store.name = payload.name
    db.commit()
    db.refresh(store)
    cnt = db.query(Transaction).filter(Transaction.store_id == store.id).count()
    return StoreSummary(
        id=store.id,
        name=store.name,
        city=store.city,
        category=store.category,
        opening_cash=store.opening_cash,
        safety_buffer=store.safety_buffer,
        currency=store.currency,
        active_dataset_name=store.active_dataset_name,
        transaction_count=cnt,
    )


@app.post("/api/v1/optimise", tags=["Optimisation"])
def optimise_decision(params: ScenarioParams, db: Session = Depends(get_db)):
    store = _get_store_or_404(db, params.store_id)
    opening_cash = params.opening_cash if params.opening_cash is not None else store.opening_cash
    safety_buffer = params.safety_buffer if params.safety_buffer is not None else store.safety_buffer

    base_receipts, base_payments, events_by_day, forecast_meta, anomalies = _assemble_cash_inputs(db, store, params)

    # Scale uncertainty band neatly for pitch_demo vs full_retail
    spread = forecast_meta["spread_by_day"] if (params.include_predicted_daily or params.mode == "full_retail") else {
        d: round(min(45_000.0, d * 950.0), 2) if d > 0 else 0.0 for d in range(params.horizon_days + 1)
    }

    result = run_optimisation_suite(
        store_id=store.id,
        opening_cash=opening_cash,
        safety_buffer=safety_buffer,
        horizon_days=params.horizon_days,
        purchase_amount=params.stock_purchase_amount,
        base_receipts=base_receipts,
        base_payments=base_payments,
        events_by_day=events_by_day,
        spread_by_day=spread,
        anchor_date=ANCHOR_DATE,
        allow_split=params.allow_split,
        max_delay_days=params.max_delay_days,
        min_tranche_amount=params.min_tranche_amount,
        supplier_credit_term_days=params.supplier_credit_term_days,
    )
    result["anomalies"] = anomalies
    result["forecast_meta"] = {
        k: v
        for k, v in forecast_meta.items()
        if k not in {"daily_inflow_forecast", "daily_outflow_forecast", "spread_by_day"}
    }
    return result


@app.get("/api/v1/forecast/{store_id}", tags=["Forecast & Risk"])
def get_forecast_report(
    store_id: str,
    horizon_days: int = Query(30, ge=7, le=90),
    sales_drop_pct: float = Query(0.0, ge=0.0, le=60.0),
    db: Session = Depends(get_db),
):
    store = _get_store_or_404(db, store_id)
    txs = db.query(Transaction).filter(Transaction.store_id == store.id).order_by(Transaction.tx_date.asc()).all()
    history = [_tx_to_dict(t) for t in txs if t.day_offset < 0 or t.status == "actual"]
    fc = run_forecast_engine(history, horizon_days=horizon_days, sales_drop_pct=sales_drop_pct)
    anomalies = detect_anomalies([_tx_to_dict(t) for t in txs])
    return {
        "store_id": store.id,
        "store_name": store.name,
        "forecast": fc,
        "anomalies": anomalies,
    }


@app.get("/api/v1/anomalies/{store_id}", tags=["Forecast & Risk"])
def get_anomalies(store_id: str, threshold: float = Query(3.5, ge=2.0, le=8.0), db: Session = Depends(get_db)):
    store = _get_store_or_404(db, store_id)
    txs = [_tx_to_dict(t) for t in db.query(Transaction).filter(Transaction.store_id == store.id).all()]
    items = detect_anomalies(txs, threshold=threshold)
    return {"store_id": store.id, "threshold": threshold, "count": len(items), "anomalies": items}


@app.post("/api/v1/data/upload/{store_id}", tags=["Data Pipeline"])
async def upload_dataset(store_id: str, file: UploadFile = File(...), db: Session = Depends(get_db)):
    store = _get_store_or_404(db, store_id)
    raw = await file.read()
    try:
        records, report = ingest_file(raw, file.filename or "uploaded.csv", store_id=store.id, anchor_date=ANCHOR_DATE)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    # Replace existing store transactions cleanly inside one transaction
    db.query(Transaction).filter(Transaction.store_id == store.id).delete()
    db.bulk_insert_mappings(Transaction, records)
    store.active_dataset_name = report["filename"]
    log = IngestionLog(
        store_id=store.id,
        filename=report["filename"],
        raw_rows=report["raw_rows"],
        valid_rows=report["valid_rows"],
        duplicates_removed=report["duplicates_removed"],
        nulls_imputed=report["nulls_imputed"],
        invalid_rows_dropped=report["invalid_rows_dropped"],
        anomalies_flagged=report["anomalies_flagged"],
        schema_status=report["schema_status"],
        summary_json=json.dumps(report),
    )
    db.add(log)
    db.commit()
    return {"status": "ingested", "report": report}


@app.get("/api/v1/data/logs/{store_id}", tags=["Data Pipeline"])
def get_ingestion_logs(store_id: str, db: Session = Depends(get_db)):
    _get_store_or_404(db, store_id)
    logs = (
        db.query(IngestionLog)
        .filter(IngestionLog.store_id == store_id)
        .order_by(IngestionLog.id.desc())
        .limit(15)
        .all()
    )
    return [
        {
            "id": l.id,
            "filename": l.filename,
            "raw_rows": l.raw_rows,
            "valid_rows": l.valid_rows,
            "duplicates_removed": l.duplicates_removed,
            "nulls_imputed": l.nulls_imputed,
            "invalid_rows_dropped": l.invalid_rows_dropped,
            "anomalies_flagged": l.anomalies_flagged,
            "schema_status": l.schema_status,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        }
        for l in logs
    ]


@app.post("/api/v1/data/reset/{store_id}", tags=["Data Pipeline"])
def reset_store_data(store_id: str, db: Session = Depends(get_db)):
    store = _get_store_or_404(db, store_id)
    seed = 42 if store_id == DEFAULT_STORE_ID else 99
    rows = generate_synthetic_retail_rows(store_id, seed=seed)
    if store_id != DEFAULT_STORE_ID:
        for r in rows:
            r["amount"] = round(r["amount"] * 1.35, 0)
            r["source_file"] = "sample_hardware_12m.csv"

    db.query(Transaction).filter(Transaction.store_id == store_id).delete()
    db.bulk_insert_mappings(Transaction, rows)
    store.opening_cash = 500_000.0 if store_id == DEFAULT_STORE_ID else 750_000.0
    store.safety_buffer = 100_000.0 if store_id == DEFAULT_STORE_ID else 150_000.0
    store.active_dataset_name = "sample_pune_retail_12m.csv" if store_id == DEFAULT_STORE_ID else "sample_hardware_12m.csv"
    db.add(
        IngestionLog(
            store_id=store.id,
            filename=store.active_dataset_name,
            raw_rows=len(rows),
            valid_rows=len(rows),
            duplicates_removed=0,
            nulls_imputed=0,
            invalid_rows_dropped=0,
            anomalies_flagged=3,
            schema_status="verified",
        )
    )
    db.commit()
    return {"status": "reset", "rows_loaded": len(rows), "store_id": store_id}


@app.get("/api/v1/data/sample-csv", tags=["Data Pipeline"])
def download_sample_csv():
    path = DATA_DIR / "sample_pune_retail_12m.csv"
    if not path.exists():
        rows = generate_synthetic_retail_rows(DEFAULT_STORE_ID, seed=42)
        export_sample_csv(rows)
    return FileResponse(path, media_type="text/csv", filename="sample_pune_retail_12m.csv")


@app.get("/api/v1/export/ledger/{store_id}", tags=["Exports"])
def export_ledger(
    store_id: str,
    plan_code: str = Query("PLAN_B"),
    format: str = Query("csv", pattern="^(csv|xlsx)$"),
    stock_purchase_amount: float = Query(200_000.0),
    horizon_days: int = Query(30),
    sales_drop_pct: float = Query(0.0),
    receivable_delay_days: int = Query(0),
    mode: str = Query("pitch_demo"),
    db: Session = Depends(get_db),
):
    params = ScenarioParams(
        store_id=store_id,
        horizon_days=horizon_days,
        stock_purchase_amount=stock_purchase_amount,
        sales_drop_pct=sales_drop_pct,
        receivable_delay_days=receivable_delay_days,
        mode="full_retail" if mode == "full_retail" else "pitch_demo",
    )
    opt = optimise_decision(params, db)
    plan = next((p for p in opt["plans"] if p["code"] == plan_code), opt["plans"][1])

    df_rows = []
    for r in plan["daily_ledger"]:
        ev_desc = "; ".join([f"{e['category']} (₹{e['amount']:,.0f})" for e in r["events"]])
        df_rows.append(
            {
                "Day": r["day"],
                "Date": r["date"],
                "Opening_INR": r["opening"],
                "Receipts_INR": r["receipts"],
                "Payments_INR": r["payments"],
                "Stock_Order_INR": r["stock_outflow"],
                "Closing_INR": r["closing"],
                "Buffer_Gap_INR": r["buffer_gap"],
                "Status": "BREACH" if r["is_breach"] else "SAFE",
                "Events": ev_desc,
            }
        )
    df = pd.DataFrame(df_rows)

    if format == "xlsx":
        buf = io.BytesIO()
        with pd.ExcelWriter(buf, engine="openpyxl") as writer:
            df.to_excel(writer, index=False, sheet_name=f"{plan_code}_Ledger")
        buf.seek(0)
        return StreamingResponse(
            buf,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="CashAhead_{store_id}_{plan_code}.xlsx"'},
        )

    csv_buf = io.StringIO()
    df.to_csv(csv_buf, index=False)
    return StreamingResponse(
        iter([csv_buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="CashAhead_{store_id}_{plan_code}.csv"'},
    )


@app.post("/api/v1/copilot/chat", tags=["Copilot"])
def copilot_chat(payload: CopilotRequest, db: Session = Depends(get_db)):
    opt = optimise_decision(payload.scenario, db)
    return answer_copilot_query(
        message=payload.message,
        opt_result=opt,
        anomalies=opt.get("anomalies", []),
        forecast_meta=opt.get("forecast_meta", {}),
        sales_drop_pct=payload.scenario.sales_drop_pct,
        receivable_delay_days=payload.scenario.receivable_delay_days,
    )


@app.get("/api/v1/decisions/{store_id}", tags=["Owner Approvals"])
def list_decisions(store_id: str, db: Session = Depends(get_db)):
    _get_store_or_404(db, store_id)
    rows = (
        db.query(DecisionAudit)
        .filter(DecisionAudit.store_id == store_id)
        .order_by(DecisionAudit.id.desc())
        .limit(30)
        .all()
    )
    return [
        {
            "id": r.id,
            "plan_code": r.plan_code,
            "plan_title": r.plan_title,
            "action": r.action,
            "purchase_amount": r.purchase_amount,
            "schedule": json.loads(r.schedule_json),
            "lowest_cash": r.lowest_cash,
            "disruption_score": r.disruption_score,
            "owner_note": r.owner_note,
            "approved_by": r.approved_by,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.post("/api/v1/decisions", tags=["Owner Approvals"])
def record_decision(payload: DecisionApprovalRequest, db: Session = Depends(get_db)):
    _get_store_or_404(db, payload.store_id)
    record = DecisionAudit(
        store_id=payload.store_id,
        plan_code=payload.plan_code,
        plan_title=payload.plan_title,
        action=payload.action,
        purchase_amount=payload.purchase_amount,
        schedule_json=json.dumps([s.model_dump() for s in payload.schedule]),
        lowest_cash=payload.lowest_cash,
        disruption_score=payload.disruption_score,
        owner_note=payload.owner_note or "",
        approved_by=payload.approved_by,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return {"status": "recorded", "id": record.id, "action": record.action, "plan_code": record.plan_code}
