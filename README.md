# CashAhead — Retail Financial Intelligence & Decision Optimisation

**Team ChadCoders** · VishwaNova 2.0 (MIT-WPU) · Leader: **Uday Kolse** (NBNSTIC)

> CashAhead turns fragmented retail SME data into a dated cash forecast, stress-tests purchase/sales/delay scenarios, computes the **least-disruption feasible order schedule** using a real **PuLP CBC MILP solver**, and explains every figure through a **tool-grounded Copilot**.

---

## Architecture Overview

```
React + Vite + Recharts Desktop UI  (Optional Electron native window)
             │  REST JSON (/api/v1/*)
             ▼
Python FastAPI Backend (:8000, Swagger UI at /docs)
  ├── Data Pipeline      (Pandas / NumPy / OpenPyXL: schema check, SHA-256 dedup, null repair)
  ├── Ledger Engine      (Exact arithmetic: Opening + Receipts − Payments per day, 30/60/90d)
  ├── Forecast Engine    (statsmodels Holt-Winters vs Seasonal Naive 60-day MAE holdout gate)
  ├── Anomaly Engine     (Iglewicz & Hoaglin Robust Z-Score using Median + MAD)
  ├── MILP Optimiser     (Real PuLP 2.x + CBC solver minimizing ₹_Lakhs_Delayed × Days_Delayed)
  ├── Tool Copilot       (Zero-hallucination local tool traces; optional LLM API hook)
  └── Database           (SQLAlchemy ORM: SQLite zero-config locally, PostgreSQL-ready)
```

---

## Quick Start (Local Laptop)

### 1. Backend (Terminal 1)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
- API Health: `http://localhost:8000/api/v1/health`
- Interactive Swagger Docs: `http://localhost:8000/docs`

### 2. Frontend (Terminal 2)
```bash
cd frontend
npm install
npm run dev
```
- Open **`http://localhost:5173`**

### Optional: Native Desktop Window (Electron)
```bash
cd frontend
npm install --save-dev electron
npm run electron
```

### One-Command Launch (Mac/Linux/Git Bash)
```bash
chmod +x start.sh && ./start.sh
```

---

## Team Ownership Map (4 Members)

| Member Role | Primary Folders |
|---|---|
| Data & Backend | `backend/app/main.py`, `db.py`, `engines/data_pipeline.py` |
| Forecasting & Risk | `backend/app/engines/ledger.py`, `forecast.py`, `anomaly.py`, `seed.py` |
| Optimisation | `backend/app/engines/optimiser.py`, `frontend/src/views/OptimiserView.jsx` |
| Frontend & Copilot | `frontend/src/`, `backend/app/engines/copilot.py` |

---

## Key API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Engine health & row counts |
| `GET` | `/api/v1/stores` | List multi-store profiles |
| `POST` | `/api/v1/optimise` | Solve Plan A/B/C via PuLP CBC + ledger + anomalies |
| `GET` | `/api/v1/forecast/{store_id}` | 12-month history & 60-day MAE holdout backtest |
| `GET` | `/api/v1/anomalies/{store_id}` | Robust Z-score unusual transaction flags |
| `POST` | `/api/v1/data/upload/{store_id}` | Ingest CSV / Excel `.xlsx` with hygiene report |
| `GET` | `/api/v1/data/sample-csv` | Download 12-month synthetic dataset |
| `GET` | `/api/v1/export/ledger/{store_id}?format=csv\|xlsx` | Export computed ledger |
| `POST` | `/api/v1/copilot/chat` | Tool-grounded Copilot response + traces |
| `GET/POST` | `/api/v1/decisions` | Persistent owner approval audit trail |

---

## GitHub Push Steps
```bash
cd cashahead
git init
git add .
git commit -m "feat: CashAhead full-stack desktop prototype (FastAPI + PuLP MILP + React)"
git branch -M main
git remote add origin https://github.com/<your-username>/cashahead-vishwanova.git
git push -u origin main
```

## Switching to PostgreSQL (Production)
Set one environment variable before starting FastAPI:
```bash
export DATABASE_URL="postgresql://user:password@host:5432/cashahead"
```
