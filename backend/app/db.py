"""SQLAlchemy ORM schema (SQLite locally, PostgreSQL-ready via DATABASE_URL)."""

from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    Boolean,
    create_engine,
)
from sqlalchemy.orm import declarative_base, sessionmaker, relationship

from app.config import DATABASE_URL

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, future=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)
Base = declarative_base()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Store(Base):
    __tablename__ = "stores"

    id = Column(String(32), primary_key=True)
    name = Column(String(120), nullable=False)
    city = Column(String(64), nullable=False, default="Pune")
    category = Column(String(64), nullable=False, default="General Retail & FMCG")
    opening_cash = Column(Float, nullable=False, default=500_000.0)
    safety_buffer = Column(Float, nullable=False, default=100_000.0)
    currency = Column(String(8), nullable=False, default="INR")
    active_dataset_name = Column(String(255), nullable=False, default="pitch_demo_baseline")
    created_at = Column(DateTime, default=utcnow)

    transactions = relationship("Transaction", back_populates="store", cascade="all, delete-orphan")
    decisions = relationship("DecisionAudit", back_populates="store", cascade="all, delete-orphan")


class Transaction(Base):
    """Unified ledger & historical series table."""

    __tablename__ = "transactions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    store_id = Column(String(32), ForeignKey("stores.id", ondelete="CASCADE"), index=True, nullable=False)
    tx_date = Column(String(10), index=True, nullable=False)  # YYYY-MM-DD
    day_offset = Column(Integer, index=True, nullable=False)    # <0 history, >=0 forecast horizon
    tx_type = Column(String(16), nullable=False)                # "inflow" | "outflow"
    category = Column(String(64), nullable=False)
    amount = Column(Float, nullable=False)
    counterparty = Column(String(128), nullable=False, default="Retail Counter")
    status = Column(String(24), nullable=False, default="scheduled")  # actual | scheduled | predicted
    is_fixed_due = Column(Boolean, nullable=False, default=False)
    source_file = Column(String(255), nullable=False, default="seed")
    dedup_hash = Column(String(64), index=True, nullable=False)
    notes = Column(Text, nullable=True)

    store = relationship("Store", back_populates="transactions")


class IngestionLog(Base):
    __tablename__ = "ingestion_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    store_id = Column(String(32), ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    filename = Column(String(255), nullable=False)
    raw_rows = Column(Integer, nullable=False)
    valid_rows = Column(Integer, nullable=False)
    duplicates_removed = Column(Integer, nullable=False)
    nulls_imputed = Column(Integer, nullable=False)
    invalid_rows_dropped = Column(Integer, nullable=False)
    anomalies_flagged = Column(Integer, nullable=False)
    schema_status = Column(String(32), nullable=False, default="verified")
    summary_json = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow)


class DecisionAudit(Base):
    """Owner approval workflow log (Accept / Edit / Reject)."""

    __tablename__ = "decision_audits"

    id = Column(Integer, primary_key=True, autoincrement=True)
    store_id = Column(String(32), ForeignKey("stores.id", ondelete="CASCADE"), nullable=False)
    plan_code = Column(String(32), nullable=False)         # PLAN_A | PLAN_B | PLAN_C | CUSTOM
    plan_title = Column(String(120), nullable=False)
    action = Column(String(24), nullable=False)            # accepted | edited | rejected
    purchase_amount = Column(Float, nullable=False)
    schedule_json = Column(Text, nullable=False)
    lowest_cash = Column(Float, nullable=False)
    disruption_score = Column(Float, nullable=False)
    owner_note = Column(Text, nullable=True)
    approved_by = Column(String(80), nullable=False, default="Store Owner")
    created_at = Column(DateTime, default=utcnow)

    store = relationship("Store", back_populates="decisions")


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
