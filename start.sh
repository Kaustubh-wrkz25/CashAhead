#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
echo "Starting CashAhead Backend (FastAPI + PuLP CBC) on http://localhost:8000 ..."
(cd "$ROOT/backend" && python3 -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload) &
BACK_PID=$!

echo "Starting CashAhead Frontend (React + Vite) on http://localhost:5173 ..."
(cd "$ROOT/frontend" && npm run dev) &
FRONT_PID=$!

trap "kill $BACK_PID $FRONT_PID 2>/dev/null || true" EXIT
wait
