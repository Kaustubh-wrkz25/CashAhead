"""Robust Z-Score (Median + MAD) anomaly detector for unusual bills/transactions."""

from typing import Any, Dict, List
import numpy as np


def detect_anomalies(transactions: List[Dict[str, Any]], threshold: float = 3.5) -> List[Dict[str, Any]]:
    """Flag unusual transaction amounts per tx_type using modified Z-score (Iglewicz & Hoaglin).

    M_i = 0.6745 * (x_i - median) / MAD
    No hardcoded days or amounts — pure robust statistics so extreme outliers don't mask themselves.
    """
    if len(transactions) < 6:
        return []

    anomalies: List[Dict[str, Any]] = []
    # Group by tx_type so retail daily inflows aren't compared directly against supplier lump sums.
    groups: Dict[str, List[Dict[str, Any]]] = {"inflow": [], "outflow": []}
    for tx in transactions:
        t = str(tx.get("tx_type", "")).lower()
        if bool(tx.get("is_fixed_due", False)):
            continue
        if t in groups and float(tx.get("amount", 0)) > 0:
            groups[t].append(tx)

    for tx_type, items in groups.items():
        if len(items) < 5:
            continue
        amounts = np.array([float(x["amount"]) for x in items], dtype=float)
        median = float(np.median(amounts))
        abs_dev = np.abs(amounts - median)
        mad = float(np.median(abs_dev))
        if mad == 0:
            # Fall back to IQR-based scale if MAD is 0 (e.g., constant daily bills)
            q75, q25 = np.percentile(amounts, [75, 25])
            iqr = float(q75 - q25)
            scale = iqr / 1.349 if iqr > 0 else float(np.std(amounts))
        else:
            scale = mad / 0.6745

        if scale <= 1e-6:
            continue

        for item, amt in zip(items, amounts):
            z_score = float((amt - median) / scale)
            if abs(z_score) >= threshold and amt >= median * 1.45:
                severity = "critical" if abs(z_score) >= 5.5 else "warning"
                anomalies.append(
                    {
                        "date": item.get("tx_date", ""),
                        "day_offset": int(item.get("day_offset", 0)),
                        "tx_type": tx_type,
                        "category": item.get("category", "General"),
                        "counterparty": item.get("counterparty", "Unknown"),
                        "amount": round(float(amt), 2),
                        "baseline_median": round(median, 2),
                        "ratio_to_median": round(float(amt / median), 2) if median > 0 else None,
                        "robust_z_score": round(z_score, 2),
                        "severity": severity,
                        "reason": (
                            f"{item.get('category', 'Entry')} of ₹{amt:,.0f} is "
                            f"{amt / max(median, 1):.1f}× typical {tx_type} median "
                            f"(₹{median:,.0f}, robust z = {z_score:.2f})."
                        ),
                    }
                )

    anomalies.sort(key=lambda x: abs(x["robust_z_score"]), reverse=True)
    return anomalies[:25]
