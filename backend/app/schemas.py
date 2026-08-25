from pydantic import BaseModel


class Credentials(BaseModel):
    email: str
    password: str


class SignupRequest(Credentials):
    name: str


class AuthResponse(BaseModel):
    token: str
    user: dict


class AnalysisResponse(BaseModel):
    id: str | None = None
    source_name: str
    data_points: int
    forecast: list[dict]
    interval_coverage: float
    mean_absolute_error: float
    confidence_drift_index: float
    operator_trust_score: float
    trust_level: str
    attribution_stability: float
    feature_attributions: list[dict]
    model_note: str


class BriefingResponse(BaseModel):
    briefing: str
    provider: str


class PredictionRequest(BaseModel):
    asset_type: str = "hybrid"
    capacity_mw: float = 120
    irradiance_wm2: float = 720
    wind_speed_ms: float = 9.4
    temperature_c: float = 27
    cloud_cover_pct: float = 24
    battery_soc_pct: float = 68
    grid_demand_mw: float = 72
    horizon_hours: int = 24


class PredictionResponse(BaseModel):
    id: str | None = None
    model_version: str
    generated_at: str
    asset_type: str
    forecast: list[dict]
    generation_now_mw: float
    forecast_peak_mw: float
    ramp_rate_mw: float
    operator_trust_score: float
    trust_level: str
    confidence_drift_index: float
    interval_coverage: float
    attribution_stability: float
    curtailment_risk: float
    demand_coverage: float
    feature_attributions: list[dict]
    alerts: list[dict]
    recommendation: str
    model_note: str


class PredictionHistoryItem(BaseModel):
    id: str
    created_at: str
    inputs: dict
    result: PredictionResponse
