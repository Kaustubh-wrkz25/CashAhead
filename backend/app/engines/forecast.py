"""Time-series forecasting engine: Holt-Winters vs Seasonal Naive baseline (MAE holdout)."""

from typing import Any, Dict, List
import numpy as np
import pandas as pd

try:
    from statsmodels.tsa.holtwinters import ExponentialSmoothing
    HAS_STATSMODELS = True
except Exception:
    HAS_STATSMODELS = False


def _seasonal_naive(series: np.ndarray, horizon: int, season_len: int = 7) -> np.ndarray:
    if len(series) < season_len:
        return np.repeat(np.mean(series) if len(series) else 0.0, horizon)
    tail = series[-season_len:]
    reps = int(np.ceil(horizon / season_len))
    return np.tile(tail, reps)[:horizon]


def _fit_holt_winters(series: np.ndarray, horizon: int, season_len: int = 7) -> np.ndarray:
    if not HAS_STATSMODELS or len(series) < season_len * 3:
        return _seasonal_naive(series, horizon, season_len)
    try:
        model = ExponentialSmoothing(
            series,
            trend="add",
            seasonal="add",
            seasonal_periods=season_len,
            initialization_method="estimated",
        ).fit(optimized=True, use_brute=False)
        preds = np.asarray(model.forecast(horizon), dtype=float)
        return np.maximum(0.0, preds)
    except Exception:
        return _seasonal_naive(series, horizon, season_len)


def run_forecast_engine(
    history_records: List[Dict[str, Any]],
    horizon_days: int = 30,
    sales_drop_pct: float = 0.0,
) -> Dict[str, Any]:
    """Train & evaluate Holt-Winters vs Seasonal Naive on a 2-month (60-day) holdout split.

    Follows Slide 7 rule: "a complex model is used only if it beats seasonal naive on held-out data (MAE)".
    """
    if not history_records:
        return {
            "model_selected": "Insufficient History (Baseline)",
            "holt_winters_mae": None,
            "seasonal_naive_mae": None,
            "improvement_pct": 0.0,
            "residual_std": 8000.0,
            "history_days": 0,
            "holdout_days": 0,
            "daily_inflow_forecast": {d: 0.0 for d in range(1, horizon_days + 1)},
            "daily_outflow_forecast": {d: 0.0 for d in range(1, horizon_days + 1)},
            "spread_by_day": {d: 6000.0 + d * 800.0 for d in range(horizon_days + 1)},
            "holdout_comparison": [],
            "history_series": [],
        }

    df = pd.DataFrame(history_records)
    df["tx_date"] = pd.to_datetime(df["tx_date"])
    # Exclude large lump-sum scheduled items from POS daily demand smoothing
    non_fixed_in = df[(df["tx_type"] == "inflow") & (~df["is_fixed_due"].astype(bool))]
    if len(non_fixed_in) < 14:
        non_fixed_in = df[df["tx_type"] == "inflow"]
    daily_in = non_fixed_in.groupby("tx_date")["amount"].sum().sort_index()
    # Clip single one-off bulk corporate spike via 98th percentile for cleaner seasonality fit
    if len(daily_in) >= 30:
        cap = float(np.percentile(daily_in.values, 98))
        daily_in_clean = daily_in.clip(upper=cap)
    else:
        daily_in_clean = daily_in
    daily_out = (
        df[(df["tx_type"] == "outflow") & (~df["is_fixed_due"].astype(bool))]
        .groupby("tx_date")["amount"]
        .sum()
        .sort_index()
    )

    if len(daily_in) < 14:
        avg_in = float(daily_in.mean()) if len(daily_in) else 0.0
        avg_out = float(daily_out.mean()) if len(daily_out) else 0.0
        drop_factor = 1.0 - sales_drop_pct / 100.0
        return {
            "model_selected": "Simple Mean Baseline (Short History)",
            "holt_winters_mae": None,
            "seasonal_naive_mae": None,
            "improvement_pct": 0.0,
            "residual_std": round(avg_in * 0.25, 2),
            "history_days": int(len(daily_in)),
            "holdout_days": 0,
            "daily_inflow_forecast": {d: round(avg_in * drop_factor, 2) for d in range(1, horizon_days + 1)},
            "daily_outflow_forecast": {d: round(avg_out, 2) for d in range(1, horizon_days + 1)},
            "spread_by_day": {d: round(avg_in * 0.15 * np.sqrt(max(d, 1)), 2) for d in range(horizon_days + 1)},
            "holdout_comparison": [],
            "history_series": [],
        }

    # Reindex to continuous daily calendar
    full_idx = pd.date_range(daily_in.index.min(), daily_in.index.max(), freq="D")
    in_series_s = daily_in_clean.reindex(full_idx, fill_value=0.0)
    in_raw_s = daily_in.reindex(full_idx, fill_value=0.0)
    out_series_s = daily_out.reindex(full_idx, fill_value=0.0)

    in_vals = in_series_s.values.astype(float)
    out_vals = out_series_s.values.astype(float)
    n = len(in_vals)

    # 2-month (60d) holdout when we have >= 120 days, else 20% holdout
    holdout_n = 60 if n >= 150 else max(7, n // 5)
    train_in = in_vals[:-holdout_n]
    test_in = in_vals[-holdout_n:]
    test_dates = [d.strftime("%Y-%m-%d") for d in full_idx[-holdout_n:]]

    naive_test_pred = _seasonal_naive(train_in, holdout_n, season_len=7)
    hw_test_pred = _fit_holt_winters(train_in, holdout_n, season_len=7)

    naive_mae = float(np.mean(np.abs(test_in - naive_test_pred)))
    hw_mae = float(np.mean(np.abs(test_in - hw_test_pred)))

    if hw_mae <= naive_mae and HAS_STATSMODELS:
        selected_model = "Holt-Winters Additive (Weekly Seasonality)"
        selection_reason = f"Holt-Winters beat Seasonal Naive on the {holdout_n}-day holdout (₹{hw_mae:,.0f} vs ₹{naive_mae:,.0f} MAE)."
        full_in_fc = _fit_holt_winters(in_vals, horizon_days, season_len=7)
        full_out_fc = _fit_holt_winters(out_vals, horizon_days, season_len=7)
        winning_residuals = test_in - hw_test_pred
        improvement_pct = round(((naive_mae - hw_mae) / max(naive_mae, 1e-6)) * 100.0, 1)
    else:
        selected_model = "Seasonal Naive (Baseline Won MAE)"
        selection_reason = f"Safety gate kept Seasonal Naive because holdout MAE (₹{naive_mae:,.0f}) slightly beat Holt-Winters (₹{hw_mae:,.0f})."
        full_in_fc = _seasonal_naive(in_vals, horizon_days, season_len=7)
        full_out_fc = _seasonal_naive(out_vals, horizon_days, season_len=7)
        winning_residuals = test_in - naive_test_pred
        improvement_pct = 0.0

    residual_std = float(np.std(winning_residuals)) if len(winning_residuals) > 1 else 6000.0
    drop_factor = 1.0 - (sales_drop_pct / 100.0)

    daily_inflow_fc = {d: round(float(full_in_fc[d - 1]) * drop_factor, 2) for d in range(1, horizon_days + 1)}
    daily_outflow_fc = {d: round(float(full_out_fc[d - 1]), 2) for d in range(1, horizon_days + 1)}
    # P10 / P90 uncertainty grows with sqrt(day) using empirical holdout residual std
    spread_by_day = {
        d: round(1.28 * residual_std * np.sqrt(max(d, 0) * 0.45 + 0.1), 2) if d > 0 else 0.0
        for d in range(horizon_days + 1)
    }

    holdout_comparison = [
        {
            "date": dt,
            "actual": round(float(act), 2),
            "holt_winters": round(float(hw), 2),
            "seasonal_naive": round(float(sn), 2),
        }
        for dt, act, hw, sn in zip(test_dates, test_in, hw_test_pred, naive_test_pred)
    ]

    # Sample weekly aggregated history for clean UI visualization
    hist_df = pd.DataFrame({"date": full_idx, "inflow": in_vals, "outflow": out_vals})
    hist_df["week"] = hist_df["date"].dt.to_period("W").apply(lambda r: r.start_time.strftime("%Y-%m-%d"))
    weekly = hist_df.groupby("week")[["inflow", "outflow"]].sum().reset_index()
    history_series = [
        {"week": row["week"], "inflow": round(float(row["inflow"]), 2), "outflow": round(float(row["outflow"]), 2)}
        for row in weekly.to_dict(orient="records")
    ]

    return {
        "model_selected": selected_model,
        "holt_winters_mae": round(hw_mae, 2),
        "seasonal_naive_mae": round(naive_mae, 2),
        "naive_winning_reason": selection_reason,
        "improvement_pct": improvement_pct,
        "residual_std": round(residual_std, 2),
        "history_days": int(n),
        "holdout_days": int(holdout_n),
        "avg_daily_inflow": round(float(np.mean(in_vals)), 2),
        "avg_daily_outflow": round(float(np.mean(out_vals)), 2),
        "daily_inflow_forecast": daily_inflow_fc,
        "daily_outflow_forecast": daily_outflow_fc,
        "spread_by_day": spread_by_day,
        "holdout_comparison": holdout_comparison,
        "history_series": history_series,
    }
