"""Application configuration for CashAhead backend."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{(DATA_DIR / 'cashahead.db').as_posix()}",
)

# Optional external LLM configuration for Copilot explanation layer.
# When unset, CashAhead uses its deterministic tool-grounded response engine
# so zero figures are ever hallucinated and the demo works 100% offline.
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")

DEFAULT_STORE_ID = "MH-PUNE-01"
DEFAULT_SAFETY_BUFFER = 100_000.0
CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:3000",
    "null",
]
