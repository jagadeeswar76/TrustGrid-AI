import csv
import io
from datetime import datetime, timedelta
import numpy as np

REQUIRED = {"timestamp", "generation_mw"}


def _number(value: str, field: str) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        raise ValueError(f"'{field}' must contain numeric values.")


def parse_csv(raw: bytes):
    try:
        rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
    except UnicodeDecodeError as exc:
        raise ValueError("CSV must be UTF-8 encoded.") from exc
    if not rows or not REQUIRED.issubset(rows[0].keys()):
        raise ValueError("CSV needs timestamp and generation_mw columns.")
    numeric = [key for key in rows[0] if key not in {"timestamp", "generation_mw"}]
    parsed = []
    for index, row in enumerate(rows, start=2):
        try:
            stamp = datetime.fromisoformat(row["timestamp"].replace("Z", "+00:00"))
            generation = _number(row["generation_mw"], "generation_mw")
            context = {key: _number(row[key], key) for key in numeric if row.get(key, "").strip()}
            parsed.append((stamp, generation, context))
        except ValueError as exc:
            raise ValueError(f"Row {index}: {exc}") from exc
    parsed.sort(key=lambda item: item[0])
    if len(parsed) < 12:
        raise ValueError("At least 12 chronological data rows are required to train an analysis.")
    return parsed, numeric


def run_analysis(raw: bytes, horizon: int):
    series, candidate_features = parse_csv(raw)
    horizon = max(1, min(horizon, 48))
    timestamps = [row[0] for row in series]
    target = np.array([row[1] for row in series], dtype=float)
    usable_features = [f for f in candidate_features if sum(f in row[2] for row in series) >= len(series) * .8]
    feature_names = ["previous_generation", "hour_sin", "hour_cos", *usable_features]
    default_context = {f: float(np.median([r[2][f] for r in series if f in r[2]])) for f in usable_features}

    # One-step training rows; timestamp cyclic encoding prevents treating time as a raw integer.
    X, y = [], []
    for i in range(1, len(series)):
        hour = timestamps[i].hour + timestamps[i].minute / 60
        X.append([target[i - 1], np.sin(2 * np.pi * hour / 24), np.cos(2 * np.pi * hour / 24), *[series[i][2].get(f, default_context[f]) for f in usable_features]])
        y.append(target[i])
    X, y = np.asarray(X), np.asarray(y)
    split = max(8, int(len(X) * .8))
    split = min(split, len(X) - 2)
    train_x, train_y, test_x, test_y = X[:split], y[:split], X[split:], y[split:]
    means, scales = train_x.mean(axis=0), train_x.std(axis=0)
    scales[scales < 1e-8] = 1
    tx = (train_x - means) / scales
    ridge = 0.8
    beta = np.linalg.solve(tx.T @ tx + ridge * np.eye(tx.shape[1]), tx.T @ train_y)
    intercept = train_y.mean() - ((means / scales) @ beta)
    weights = beta / scales
    test_pred = test_x @ weights + intercept
    residuals = np.abs(test_y - test_pred)
    radius = float(np.quantile(residuals, .9)) if len(residuals) else float(np.std(train_y))
    coverage = float(np.mean(residuals <= radius) * 100) if len(residuals) else 0.0
    mae = float(np.mean(residuals)) if len(residuals) else 0.0

    last_stamp, last_generation, last_context = series[-1]
    positive_deltas = [(timestamps[i] - timestamps[i - 1]).total_seconds() for i in range(1, len(timestamps))]
    cadence = timedelta(seconds=float(np.median(positive_deltas))) if positive_deltas else timedelta(hours=1)
    forecasts = []
    rolling = last_generation
    for step in range(1, horizon + 1):
        stamp = last_stamp + cadence * step
        hour = stamp.hour + stamp.minute / 60
        values = np.array([rolling, np.sin(2 * np.pi * hour / 24), np.cos(2 * np.pi * hour / 24), *[last_context.get(f, default_context[f]) for f in usable_features]])
        rolling = float(values @ weights + intercept)
        forecasts.append({"timestamp": stamp.isoformat(), "value_mw": round(rolling, 3), "lower_mw": round(rolling - radius, 3), "upper_mw": round(rolling + radius, 3)})

    abs_weights = np.abs(weights)
    contributions = abs_weights / abs_weights.sum() if abs_weights.sum() else np.ones(len(abs_weights)) / len(abs_weights)
    recent_x = X[-max(3, len(X)//4):].mean(axis=0)
    baseline_x = X[:max(3, len(X)//4)].mean(axis=0)
    shift = np.abs((recent_x - baseline_x) / (np.abs(baseline_x) + 1e-6))
    cdi = float(min(100, np.average(np.minimum(shift * 100, 100), weights=contributions)))
    stability = float(max(0, 100 - cdi))
    calibration = max(0, 100 - abs(90 - coverage) * 2)
    error_quality = max(0, 100 - (mae / (np.std(target) + 1e-6)) * 100)
    ots = float(np.clip(.40 * stability + .35 * calibration + .25 * error_quality, 0, 100))
    trust_level = "high" if ots >= 75 else "guarded" if ots >= 50 else "low"
    attribution = [{"feature": name, "influence": round(float(value * 100), 1)} for name, value in sorted(zip(feature_names, contributions), key=lambda pair: pair[1], reverse=True)]
    return {
        "source_name": "", "data_points": len(series), "forecast": forecasts,
        "interval_coverage": round(coverage, 1), "mean_absolute_error": round(mae, 3),
        "confidence_drift_index": round(cdi, 1), "operator_trust_score": round(ots, 1),
        "trust_level": trust_level, "attribution_stability": round(stability, 1),
        "feature_attributions": attribution,
        "model_note": f"Ridge regression trained on {len(train_x)} rows with {len(feature_names)} signals; interval radius derives from holdout residuals.",
    }
