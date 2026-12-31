"""Real Pandas/NumPy CSV & Excel ingestion, schema validation, deduplication, and cleaning."""

import hashlib
import io
from datetime import datetime, timedelta
from typing import Any, Dict, List, Tuple

import numpy as np
import pandas as pd

from app.engines.anomaly import detect_anomalies

REQUIRED_COLUMNS = ["date", "type", "category", "amount"]
COLUMN_ALIASES = {
    "tx_date": "date",
    "transaction_date": "date",
    "day_date": "date",
    "tx_type": "type",
    "flow": "type",
    "direction": "type",
    "value": "amount",
    "amt": "amount",
    "vendor": "counterparty",
    "party": "counterparty",
    "description": "notes",
    "memo": "notes",
    "fixed": "is_fixed_due",
    "fixed_due": "is_fixed_due",
    "day": "day_offset",
}


def compute_dedup_hash(store_id: str, tx_date: str, tx_type: str, category: str, amount: float, counterparty: str) -> str:
    payload = f"{store_id}|{tx_date}|{tx_type}|{category.strip().lower()}|{round(amount, 2)}|{counterparty.strip().lower()}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]


def _normalize_type(val: Any) -> str:
    s = str(val or "").strip().lower()
    if s in {"inflow", "in", "credit", "cr", "receipt", "sale", "sales", "income", "receivable"}:
        return "inflow"
    if s in {"outflow", "out", "debit", "dr", "payment", "expense", "payable", "bill", "salary", "rent", "stock"}:
        return "outflow"
    return ""


def ingest_file(
    file_bytes: bytes,
    filename: str,
    store_id: str,
    anchor_date: str = "2027-01-01",
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Parse CSV or Excel file, clean data, remove duplicates, impute gaps, and return hygiene report."""
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else "csv"
    if ext in {"xlsx", "xls"}:
        df = pd.read_excel(io.BytesIO(file_bytes))
    elif ext == "csv":
        df = pd.read_csv(io.BytesIO(file_bytes))
    else:
        raise ValueError(f"Unsupported file format '.{ext}'. Please upload .csv or .xlsx.")

    raw_rows = int(len(df))
    if raw_rows == 0:
        raise ValueError("Uploaded file has zero rows.")

    # Normalize column headers
    df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]
    df = df.rename(columns={k: v for k, v in COLUMN_ALIASES.items() if k in df.columns and v not in df.columns})

    # If file only has `day_offset` without `date`, derive dates from anchor_date
    anchor_dt = datetime.strptime(anchor_date, "%Y-%m-%d").date()
    if "date" not in df.columns and "day_offset" in df.columns:
        df["date"] = df["day_offset"].apply(
            lambda d: (anchor_dt + timedelta(days=int(d))).isoformat() if pd.notna(d) else None
        )

    missing_cols = [c for c in REQUIRED_COLUMNS if c not in df.columns]
    if missing_cols:
        raise ValueError(
            f"Missing required column(s): {', '.join(missing_cols)}. "
            f"Expected at least: date (or day), type, category, amount."
        )

    # Track nulls before cleaning
    null_counterparty = int(df["counterparty"].isna().sum()) if "counterparty" in df.columns else 0
    null_category = int(df["category"].isna().sum())
    null_status = int(df["status"].isna().sum()) if "status" in df.columns else 0
    nulls_imputed = null_counterparty + null_category

    # Fill optional defaults safely
    if "counterparty" not in df.columns:
        df["counterparty"] = "Retail Counter"
    else:
        df["counterparty"] = df["counterparty"].fillna("Unspecified Party").astype(str).str.strip()
        df.loc[df["counterparty"] == "", "counterparty"] = "Unspecified Party"

    df["category"] = df["category"].fillna("General").astype(str).str.strip()
    df.loc[df["category"] == "", "category"] = "General"

    if "status" not in df.columns:
        df["status"] = ""
    else:
        df["status"] = df["status"].fillna("").astype(str).str.strip().str.lower()
        nulls_imputed += null_status

    if "notes" not in df.columns:
        df["notes"] = ""
    else:
        df["notes"] = df["notes"].fillna("").astype(str)

    if "is_fixed_due" not in df.columns:
        df["is_fixed_due"] = df["category"].str.lower().str.contains("salary|payroll|rent|emi|supplier|gst|tax")
    else:
        df["is_fixed_due"] = df["is_fixed_due"].fillna(False).astype(str).str.lower().isin({"true", "1", "yes", "y"})

    # Validate & parse dates and amounts
    df["parsed_date"] = pd.to_datetime(df["date"], errors="coerce")
    df["parsed_amount"] = pd.to_numeric(
        df["amount"].astype(str).str.replace(r"[₹,\s]", "", regex=True), errors="coerce"
    ).abs()
    df["parsed_type"] = df["type"].apply(_normalize_type)

    valid_mask = (
        df["parsed_date"].notna()
        & df["parsed_amount"].notna()
        & np.isfinite(df["parsed_amount"])
        & (df["parsed_amount"] > 0)
        & (df["parsed_type"] != "")
    )
    invalid_rows_dropped = int((~valid_mask).sum())
    df = df[valid_mask].copy()

    if len(df) == 0:
        raise ValueError("No valid transaction rows remained after schema & value validation.")

    # Compute normalized fields + dedup hash
    df["tx_date"] = df["parsed_date"].dt.strftime("%Y-%m-%d")
    df["day_offset"] = (df["parsed_date"].dt.date - anchor_dt).apply(lambda d: d.days)
    df["tx_type"] = df["parsed_type"]
    df["amount"] = df["parsed_amount"].round(2)

    df["dedup_hash"] = [
        compute_dedup_hash(store_id, dt, tp, cat, amt, cp)
        for dt, tp, cat, amt, cp in zip(
            df["tx_date"], df["tx_type"], df["category"], df["amount"], df["counterparty"]
        )
    ]

    before_dedup = len(df)
    df = df.drop_duplicates(subset=["dedup_hash"], keep="first").copy()
    duplicates_removed = int(before_dedup - len(df))

    # Infer status if blank
    df["status"] = [
        st if st in {"actual", "scheduled", "predicted"} else ("actual" if off < 0 else "scheduled")
        for st, off in zip(df["status"], df["day_offset"])
    ]

    # Sort chronologically
    df = df.sort_values(by=["tx_date", "tx_type", "category"]).reset_index(drop=True)

    records: List[Dict[str, Any]] = []
    for row in df.to_dict(orient="records"):
        records.append(
            {
                "store_id": store_id,
                "tx_date": row["tx_date"],
                "day_offset": int(row["day_offset"]),
                "tx_type": row["tx_type"],
                "category": row["category"],
                "amount": float(row["amount"]),
                "counterparty": row["counterparty"],
                "status": row["status"],
                "is_fixed_due": bool(row["is_fixed_due"]),
                "source_file": filename,
                "dedup_hash": row["dedup_hash"],
                "notes": row["notes"],
            }
        )

    # Check calendar date gaps in historical inflow series
    hist_dates = sorted({r["tx_date"] for r in records if r["status"] == "actual"})
    date_gaps = 0
    if len(hist_dates) >= 2:
        d0 = datetime.strptime(hist_dates[0], "%Y-%m-%d").date()
        d1 = datetime.strptime(hist_dates[-1], "%Y-%m-%d").date()
        expected = (d1 - d0).days + 1
        date_gaps = max(0, expected - len(hist_dates))

    anomalies = detect_anomalies(records)

    report = {
        "filename": filename,
        "raw_rows": raw_rows,
        "valid_rows": len(records),
        "duplicates_removed": duplicates_removed,
        "nulls_imputed": nulls_imputed,
        "invalid_rows_dropped": invalid_rows_dropped,
        "date_gaps_detected": date_gaps,
        "anomalies_flagged": len(anomalies),
        "schema_status": "verified",
        "date_range": {
            "start": records[0]["tx_date"],
            "end": records[-1]["tx_date"],
        },
        "total_inflows": round(sum(r["amount"] for r in records if r["tx_type"] == "inflow"), 2),
        "total_outflows": round(sum(r["amount"] for r in records if r["tx_type"] == "outflow"), 2),
        "sample_anomalies": anomalies[:5],
    }
    return records, report
