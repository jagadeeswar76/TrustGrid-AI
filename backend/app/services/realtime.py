from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math

import numpy as np


MODEL_VERSION = "TG-RFM-2.1"
FEATURES = (
    "irradiance_wm2",
    "wind_speed_ms",
    "temperature_c",
    "cloud_cover_pct",
    "battery_soc_pct",
    "grid_demand_ratio",
)


def _fit_reference_models() -> dict[str, np.ndarray]:
    """Train deterministic reference models once when the service boots.

    These are inference-ready reference profiles, not customer-trained models.
    Production operators can replace the artifact without changing the API.
    """
    rng = np.random.default_rng(20260823)
    rows = 6000
    irradiance = rng.uniform(0, 1100, rows)
    wind = rng.uniform(0, 26, rows)
    temperature = rng.uniform(-8, 48, rows)
    cloud = rng.uniform(0, 100, rows)
    battery = rng.uniform(5, 100, rows)
    demand = rng.uniform(0.25, 1.2, rows)
    x = np.column_stack((irradiance, wind, temperature, cloud, battery, demand))

    solar = (irradiance / 1000) * (1 - cloud / 175) * (1 - np.maximum(temperature - 25, 0) * 0.004)
    wind_curve = np.where(
        wind < 3,
        0,
        np.where(wind <= 13, ((wind - 3) / 10) ** 3, np.where(wind <= 25, 1, 0)),
    )
    storage_support = np.clip((battery - 25) / 75, 0, 1) * np.clip(demand - 0.7, 0, 0.5) * 0.18
    solar = np.clip(solar + storage_support + rng.normal(0, 0.018, rows), 0, 1.05)
    wind_target = np.clip(wind_curve + storage_support * 0.6 + rng.normal(0, 0.018, rows), 0, 1.05)

    design = np.column_stack((np.ones(rows), x, x[:, 0] * x[:, 3], x[:, 1] ** 2, x[:, 1] ** 3))
    ridge = 0.12
    gram = design.T @ design + ridge * np.eye(design.shape[1])
    return {
        "solar": np.linalg.solve(gram, design.T @ solar),
        "wind": np.linalg.solve(gram, design.T @ wind_target),
    }


MODELS = _fit_reference_models()


def _design(values: np.ndarray) -> np.ndarray:
    return np.concatenate(([1.0], values, [values[0] * values[3], values[1] ** 2, values[1] ** 3]))


def _capacity_factor(asset_type: str, values: np.ndarray) -> float:
    if asset_type == "solar":
        prediction = _design(values) @ MODELS["solar"]
    elif asset_type == "wind":
        prediction = _design(values) @ MODELS["wind"]
    else:
        prediction = 0.56 * (_design(values) @ MODELS["solar"]) + 0.44 * (_design(values) @ MODELS["wind"])
    return float(np.clip(prediction, 0, 1.04))


def _feature_attributions(asset_type: str, values: np.ndarray) -> list[dict]:
    solar_weight = 1.0 if asset_type == "solar" else 0.0 if asset_type == "wind" else 0.56
    wind_weight = 1 - solar_weight
    raw = np.array(
        [
            solar_weight * values[0] / 1000,
            wind_weight * min(values[1] / 13, 1),
            abs(values[2] - 25) / 45 * (0.25 + solar_weight),
            solar_weight * values[3] / 100,
            values[4] / 100 * 0.22,
            values[5] * 0.16,
        ]
    )
    raw = np.maximum(raw, 0.015)
    shares = raw / raw.sum() * 100
    return [
        {"feature": name, "influence": round(float(value), 1)}
        for name, value in sorted(zip(FEATURES, shares), key=lambda pair: pair[1], reverse=True)
    ]


def _forecast(
    asset_type: str,
    capacity_mw: float,
    irradiance_wm2: float,
    wind_speed_ms: float,
    temperature_c: float,
    cloud_cover_pct: float,
    battery_soc_pct: float,
    grid_demand_mw: float,
    horizon_hours: int,
) -> dict:
    demand_ratio = grid_demand_mw / max(capacity_mw, 1)
    base = np.array((irradiance_wm2, wind_speed_ms, temperature_c, cloud_cover_pct, battery_soc_pct, demand_ratio))
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    forecast = []
    expected_values = []

    for step in range(horizon_hours + 1):
        stamp = now + timedelta(hours=step)
        hour = stamp.hour
        solar_shape = max(0.0, math.sin(math.pi * (hour - 5.5) / 13.0))
        current_shape = max(0.08, math.sin(math.pi * (now.hour - 5.5) / 13.0))
        adjusted = base.copy()
        adjusted[0] = irradiance_wm2 if step == 0 else np.clip(irradiance_wm2 * (solar_shape / current_shape) * (1 - 0.007 * step), 0, 1100)
        adjusted[1] = np.clip(wind_speed_ms + math.sin(step * 0.72) * 1.15, 0, 30)
        adjusted[2] = temperature_c + math.sin((hour - 8) / 24 * math.tau) * 2.2
        adjusted[3] = np.clip(cloud_cover_pct + math.sin(step * 0.43) * 7, 0, 100)
        factor = _capacity_factor(asset_type, adjusted)
        expected = factor * capacity_mw
        uncertainty = capacity_mw * (0.035 + adjusted[3] / 2300 + abs(adjusted[1] - wind_speed_ms) / 280)
        expected_values.append(expected)
        forecast.append(
            {
                "timestamp": stamp.isoformat(),
                "label": stamp.strftime("%H:%M"),
                "value_mw": round(expected, 2),
                "lower_mw": round(max(0, expected - uncertainty), 2),
                "upper_mw": round(min(capacity_mw * 1.05, expected + uncertainty), 2),
            }
        )

    generation_now = expected_values[0]
    ramp_rate = expected_values[1] - expected_values[0] if len(expected_values) > 1 else 0
    weather_volatility = cloud_cover_pct * 0.32 + min(abs(wind_speed_ms - 11) * 4.2, 38)
    drift = float(np.clip(7 + weather_volatility * 0.56 + abs(temperature_c - 25) * 0.22, 4, 78))
    calibration = float(np.clip(96 - drift * 0.17, 78, 96))
    demand_pressure = grid_demand_mw / max(generation_now + capacity_mw * battery_soc_pct / 900, 1)
    curtailment_risk = float(np.clip((generation_now - grid_demand_mw) / max(capacity_mw, 1) * 120, 0, 100))
    ots = float(np.clip(100 - drift * 0.48 - abs(90 - calibration) * 0.65 - max(demand_pressure - 1, 0) * 18, 35, 97))
    trust_level = "high" if ots >= 78 else "guarded" if ots >= 58 else "low"
    stability = 100 - drift

    alerts = []
    if drift > 32:
        alerts.append({"severity": "warning", "title": "Explanation drift elevated", "detail": "Weather inputs are moving beyond the stable reference envelope."})
    if demand_pressure > 1.05:
        alerts.append({"severity": "critical", "title": "Demand coverage at risk", "detail": "Expected generation and available storage may not cover current demand."})
    if curtailment_risk > 35:
        alerts.append({"severity": "info", "title": "Curtailment window detected", "detail": "Generation may exceed the active grid demand setpoint."})
    if not alerts:
        alerts.append({"severity": "success", "title": "Operating envelope stable", "detail": "No immediate trust or delivery exceptions were detected."})

    if demand_pressure > 1.05:
        recommendation = "Protect delivery: reserve battery support and review dispatch coverage for the next ramp interval."
    elif drift > 32:
        recommendation = "Hold automatic dispatch changes until the next telemetry refresh confirms the weather-driven shift."
    elif curtailment_risk > 35:
        recommendation = "Consider charging storage or lowering the export setpoint during the forecast surplus window."
    else:
        recommendation = "Continue the current dispatch plan; confidence and delivery remain inside the reference envelope."

    return {
        "model_version": MODEL_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "asset_type": asset_type,
        "forecast": forecast,
        "generation_now_mw": round(generation_now, 2),
        "forecast_peak_mw": round(max(expected_values), 2),
        "ramp_rate_mw": round(ramp_rate, 2),
        "operator_trust_score": round(ots, 1),
        "trust_level": trust_level,
        "confidence_drift_index": round(drift, 1),
        "interval_coverage": round(calibration, 1),
        "attribution_stability": round(stability, 1),
        "curtailment_risk": round(curtailment_risk, 1),
        "demand_coverage": round(min(160, 100 / max(demand_pressure, 0.01)), 1),
        "feature_attributions": _feature_attributions(asset_type, base),
        "alerts": alerts,
        "recommendation": recommendation,
        "model_note": "Inference from the pre-trained TrustGrid reference profile. Connect a validated organization model artifact before operational production use.",
    }


def run_realtime_prediction(payload: dict) -> dict:
    rounded = {
        key: round(float(payload[key]), 2)
        for key in (
            "capacity_mw",
            "irradiance_wm2",
            "wind_speed_ms",
            "temperature_c",
            "cloud_cover_pct",
            "battery_soc_pct",
            "grid_demand_mw",
        )
    }
    return _forecast(
        payload["asset_type"],
        rounded["capacity_mw"],
        rounded["irradiance_wm2"],
        rounded["wind_speed_ms"],
        rounded["temperature_c"],
        rounded["cloud_cover_pct"],
        rounded["battery_soc_pct"],
        rounded["grid_demand_mw"],
        int(payload["horizon_hours"]),
    ).copy()
