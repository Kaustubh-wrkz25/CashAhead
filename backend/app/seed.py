"""Seed realistic 12-month synthetic Pune retail dataset + Pitch Demo scenario (Slide 8 exact numbers)."""

import csv
import math
import random
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, List

from sqlalchemy.orm import Session

from app.config import DATA_DIR, DEFAULT_STORE_ID
from app.db import Store, Transaction, IngestionLog
from app.engines.data_pipeline import compute_dedup_hash

ANCHOR_DATE = "2027-01-01"


def generate_synthetic_retail_rows(store_id: str, seed: int = 42) -> List[Dict]:
    """Generate 365 days of historical retail POS data + 90 days of scheduled dues/receipts.

    Designed so:
    1. Weekly seasonality (Sat/Sun 35-45% higher sales) makes Holt-Winters genuinely beat Seasonal Naive.
    2. Historical & upcoming bills include real statistical outliers for Robust Z-Score (Median+MAD) detection.
    3. Forward scheduled dues match the exact VishwaNova 2 PPTX Slide 8 story:
       - Cash Today (Day 0): ₹5,00,000
       - Day 10 Fixed Dues: ₹1,80,000 Salaries + ₹1,20,000 Supplier Invoices = ₹3,00,000
       - Day 20 Customer Credit Receipt: ₹1,00,000
    """
    rng = random.Random(seed)
    anchor = datetime.strptime(ANCHOR_DATE, "%Y-%m-%d").date()
    rows: List[Dict] = []

    # 365 days of historical POS daily inflows + variable OpEx
    for offset in range(-365, 0):
        dt = anchor + timedelta(days=offset)
        dow = dt.weekday()  # 0=Mon .. 6=Sun
        month = dt.month

        # Mild upward growth + monthly payday bump + festive Oct/Nov bump + strong weekend lift
        trend = 1.0 + (offset + 365) * 0.00055
        dow_mult = [0.88, 0.85, 0.90, 0.94, 1.08, 1.38, 1.32][dow]
        season_mult = 1.24 if month in {10, 11} else (1.10 if month == 12 else 1.0)
        payday_mult = 1.12 if dt.day in {1, 2, 3, 4, 5} else 1.0
        noise = rng.gauss(0, 1800)

        daily_sales = max(9000.0, round(24_000.0 * trend * dow_mult * season_mult * payday_mult + noise, 0))
        rows.append(
            {
                "store_id": store_id,
                "tx_date": dt.isoformat(),
                "day_offset": offset,
                "tx_type": "inflow",
                "category": "POS Retail Sales",
                "amount": daily_sales,
                "counterparty": "Walk-in & UPI Counter",
                "status": "actual",
                "is_fixed_due": False,
                "source_file": "sample_pune_retail_12m.csv",
                "notes": f"{dt.strftime('%a')} counter settlement",
            }
        )

        # Variable daily operating expense (packaging, freight, utilities, minor restock)
        opex = max(3500.0, round(13_500.0 * (0.95 + 0.1 * dow_mult) + rng.gauss(0, 950), 0))
        rows.append(
            {
                "store_id": store_id,
                "tx_date": dt.isoformat(),
                "day_offset": offset,
                "tx_type": "outflow",
                "category": "Store OpEx",
                "amount": opex,
                "counterparty": "Local Utilities & Freight",
                "status": "actual",
                "is_fixed_due": False,
                "source_file": "sample_pune_retail_12m.csv",
                "notes": "Daily operating expense",
            }
        )

        # Monthly fixed dues on the 10th of each past month
        if dt.day == 10:
            rows.append(
                {
                    "store_id": store_id,
                    "tx_date": dt.isoformat(),
                    "day_offset": offset,
                    "tx_type": "outflow",
                    "category": "Staff Salaries",
                    "amount": 180_000.0,
                    "counterparty": "Store Team Payroll",
                    "status": "actual",
                    "is_fixed_due": True,
                    "source_file": "sample_pune_retail_12m.csv",
                    "notes": "Monthly payroll cycle",
                }
            )
            rows.append(
                {
                    "store_id": store_id,
                    "tx_date": dt.isoformat(),
                    "day_offset": offset,
                    "tx_type": "outflow",
                    "category": "Supplier Invoice",
                    "amount": 120_000.0,
                    "counterparty": "Mahalaxmi FMCG Distributors",
                    "status": "actual",
                    "is_fixed_due": True,
                    "source_file": "sample_pune_retail_12m.csv",
                    "notes": "Monthly distributor settlement",
                }
            )

        # Inject 3 realistic historical anomalous bills (for genuine Z-score detection!)
        if offset == -42:
            rows.append(
                {
                    "store_id": store_id,
                    "tx_date": dt.isoformat(),
                    "day_offset": offset,
                    "tx_type": "outflow",
                    "category": "Emergency Repair",
                    "amount": 86_500.0,
                    "counterparty": "CoolTech Refrigeration",
                    "status": "actual",
                    "is_fixed_due": False,
                    "source_file": "sample_pune_retail_12m.csv",
                    "notes": "Chiller compressor emergency replacement",
                }
            )
        if offset == -19:
            rows.append(
                {
                    "store_id": store_id,
                    "tx_date": dt.isoformat(),
                    "day_offset": offset,
                    "tx_type": "outflow",
                    "category": "Unusual Freight Charge",
                    "amount": 64_200.0,
                    "counterparty": "Express Cargo Pune",
                    "status": "actual",
                    "is_fixed_due": False,
                    "source_file": "sample_pune_retail_12m.csv",
                    "notes": "Spike: 4.5x normal freight invoice — verify duplicate",
                }
            )
        if offset == -8:
            rows.append(
                {
                    "store_id": store_id,
                    "tx_date": dt.isoformat(),
                    "day_offset": offset,
                    "tx_type": "inflow",
                    "category": "Bulk Corporate Order",
                    "amount": 142_000.0,
                    "counterparty": "Infotech Campus Pantry",
                    "status": "actual",
                    "is_fixed_due": False,
                    "source_file": "sample_pune_retail_12m.csv",
                    "notes": "One-off festive hamper bulk order",
                }
            )

    # Forward scheduled events (Days 0..90) — exact Slide 8 numbers on Day 10 & Day 20!
    scheduled = [
        # Day 10 fixed dues = ₹3,00,000 total
        (10, "outflow", "Staff Salaries", 180_000.0, "Store Team Payroll", True, "Monthly salaries due"),
        (10, "outflow", "Supplier Invoice", 120_000.0, "Mahalaxmi FMCG Distributors", True, "Distributor credit invoice due"),
        # Day 20 expected customer credit receipt = ₹1,00,000
        (20, "inflow", "Customer Receivable", 100_000.0, "Baner Caterers (Credit Ledger)", True, "Credit invoice settlement"),
        # Later months for 60d/90d horizon demo
        (40, "outflow", "Staff Salaries", 180_000.0, "Store Team Payroll", True, "Month 2 payroll"),
        (40, "outflow", "Supplier Invoice", 120_000.0, "Mahalaxmi FMCG Distributors", True, "Month 2 distributor due"),
        (50, "inflow", "Customer Receivable", 115_000.0, "Baner Caterers (Credit Ledger)", True, "Month 2 receivable"),
        (70, "outflow", "Staff Salaries", 180_000.0, "Store Team Payroll", True, "Month 3 payroll"),
        (70, "outflow", "Supplier Invoice", 125_000.0, "Mahalaxmi FMCG Distributors", True, "Month 3 distributor due"),
        (80, "inflow", "Customer Receivable", 125_000.0, "Pashan Mart Wholesale", True, "Month 3 receivable"),
    ]
    for off, tp, cat, amt, cp, fixed, note in scheduled:
        dt = anchor + timedelta(days=off)
        rows.append(
            {
                "store_id": store_id,
                "tx_date": dt.isoformat(),
                "day_offset": off,
                "tx_type": tp,
                "category": cat,
                "amount": amt,
                "counterparty": cp,
                "status": "scheduled",
                "is_fixed_due": fixed,
                "source_file": "sample_pune_retail_12m.csv",
                "notes": note,
            }
        )

    # Also add dedup hashes
    for r in rows:
        r["dedup_hash"] = compute_dedup_hash(
            r["store_id"], r["tx_date"], r["tx_type"], r["category"], r["amount"], r["counterparty"]
        )
    return rows


def export_sample_csv(rows: List[Dict]) -> Path:
    out_path = DATA_DIR / "sample_pune_retail_12m.csv"
    fieldnames = ["date", "day", "type", "category", "amount", "counterparty", "status", "is_fixed_due", "notes"]
    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in rows:
            writer.writerow(
                {
                    "date": r["tx_date"],
                    "day": r["day_offset"],
                    "type": r["tx_type"],
                    "category": r["category"],
                    "amount": r["amount"],
                    "counterparty": r["counterparty"],
                    "status": r["status"],
                    "is_fixed_due": r["is_fixed_due"],
                    "notes": r["notes"],
                }
            )
    return out_path


def seed_database(db: Session) -> None:
    """Idempotent seed for the primary store + secondary comparison store."""
    existing = db.query(Store).filter(Store.id == DEFAULT_STORE_ID).first()
    if existing:
        return

    store_1 = Store(
        id="MH-PUNE-01",
        name="Sahyadri Supermart — Kothrud",
        city="Pune",
        category="General Retail & FMCG",
        opening_cash=500_000.0,
        safety_buffer=100_000.0,
        currency="INR",
        active_dataset_name="sample_pune_retail_12m.csv",
    )
    store_2 = Store(
        id="MH-PUNE-02",
        name="Deccan Home & Hardware",
        city="Pune",
        category="Hardware & Electricals",
        opening_cash=750_000.0,
        safety_buffer=150_000.0,
        currency="INR",
        active_dataset_name="sample_hardware_12m.csv",
    )
    db.add_all([store_1, store_2])
    db.flush()

    rows_1 = generate_synthetic_retail_rows("MH-PUNE-01", seed=42)
    rows_2 = generate_synthetic_retail_rows("MH-PUNE-02", seed=99)
    # Adjust store 2 scale slightly so switching stores shows distinct real numbers
    for r in rows_2:
        r["amount"] = round(r["amount"] * 1.35, 0)
        r["source_file"] = "sample_hardware_12m.csv"
        r["dedup_hash"] = compute_dedup_hash(
            r["store_id"], r["tx_date"], r["tx_type"], r["category"], r["amount"], r["counterparty"]
        )

    db.bulk_insert_mappings(Transaction, rows_1 + rows_2)
    db.add(
        IngestionLog(
            store_id="MH-PUNE-01",
            filename="sample_pune_retail_12m.csv",
            raw_rows=len(rows_1),
            valid_rows=len(rows_1),
            duplicates_removed=0,
            nulls_imputed=0,
            invalid_rows_dropped=0,
            anomalies_flagged=3,
            schema_status="verified",
        )
    )
    db.add(
        IngestionLog(
            store_id="MH-PUNE-02",
            filename="sample_hardware_12m.csv",
            raw_rows=len(rows_2),
            valid_rows=len(rows_2),
            duplicates_removed=0,
            nulls_imputed=0,
            invalid_rows_dropped=0,
            anomalies_flagged=3,
            schema_status="verified",
        )
    )
    db.commit()
    export_sample_csv(rows_1)
