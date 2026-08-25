from contextlib import asynccontextmanager
from uuid import uuid4
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from .config import settings
from .database import SessionLocal, engine
from .models import AnalysisRecord, Base, PredictionRecord, User
from .schemas import AnalysisResponse, AuthResponse, BriefingResponse, Credentials, PredictionHistoryItem, PredictionRequest, PredictionResponse, SignupRequest
from .security import create_token, current_user_id, hash_password, verify_password
from .services.forecasting import run_analysis
from .services.briefing import create_briefing
from .services.realtime import MODEL_VERSION, run_realtime_prediction


@asynccontextmanager
async def lifespan(app: FastAPI):
    if engine:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
    yield


app = FastAPI(title="TrustGrid AI API", version="2.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=[settings.frontend_origin], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])


@app.get("/health")
async def health():
    return {"status": "ok", "database": "configured" if engine else "not_configured", "model": MODEL_VERSION, "inference": "ready"}


@app.get("/api/v1/model/status")
async def model_status():
    return {"status": "ready", "model_version": MODEL_VERSION, "mode": "pretrained_reference_inference", "uploads_required": False}


@app.post("/api/v1/predict", response_model=PredictionResponse)
async def predict(payload: PredictionRequest, user_id: str = Depends(current_user_id)):
    values = payload.model_dump()
    if values["asset_type"] not in {"solar", "wind", "hybrid"}:
        raise HTTPException(422, "asset_type must be solar, wind, or hybrid.")
    bounds = {
        "capacity_mw": (1, 5000), "irradiance_wm2": (0, 1300), "wind_speed_ms": (0, 40),
        "temperature_c": (-40, 65), "cloud_cover_pct": (0, 100), "battery_soc_pct": (0, 100),
        "grid_demand_mw": (0, 5000), "horizon_hours": (6, 48),
    }
    for field, (low, high) in bounds.items():
        if not low <= values[field] <= high:
            raise HTTPException(422, f"{field} must be between {low} and {high}.")
    result = run_realtime_prediction(values)
    result["id"] = str(uuid4())
    if SessionLocal:
        async with SessionLocal() as session:
            session.add(PredictionRecord(
                id=result["id"], user_id=user_id, model_version=result["model_version"],
                inputs=values, result=result,
            ))
            await session.commit()
    return result


def profile(user: User) -> dict:
    return {"id": user.id, "name": user.name, "email": user.email}


@app.get("/api/v1/auth/me")
async def me(user_id: str = Depends(current_user_id)):
    if not SessionLocal:
        raise HTTPException(503, "DATABASE_URL is required for account access.")
    async with SessionLocal() as session:
        user = (await session.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(401, "This account is no longer available.")
    return {"user": profile(user)}


@app.get("/api/v1/predictions", response_model=list[PredictionHistoryItem])
async def prediction_history(limit: int = Query(30, ge=1, le=100), user_id: str = Depends(current_user_id)):
    if not SessionLocal:
        raise HTTPException(503, "DATABASE_URL is required for prediction history.")
    async with SessionLocal() as session:
        records = (await session.execute(
            select(PredictionRecord)
            .where(PredictionRecord.user_id == user_id)
            .order_by(PredictionRecord.created_at.desc())
            .limit(limit)
        )).scalars().all()
    return [
        {"id": record.id, "created_at": record.created_at.isoformat(), "inputs": record.inputs, "result": record.result}
        for record in records
    ]


@app.post("/api/v1/auth/signup", response_model=AuthResponse)
async def signup(payload: SignupRequest):
    if not SessionLocal:
        raise HTTPException(503, "Configure DATABASE_URL before creating accounts.")
    if len(payload.password) < 8 or not payload.name.strip():
        raise HTTPException(422, "Use a name and a password with at least 8 characters.")
    async with SessionLocal() as session:
        exists = (await session.execute(select(User).where(User.email == payload.email.lower()))).scalar_one_or_none()
        if exists:
            raise HTTPException(409, "An account already exists for this email.")
        user = User(name=payload.name.strip(), email=payload.email.lower(), password_hash=hash_password(payload.password))
        session.add(user)
        await session.commit()
        await session.refresh(user)
    return {"token": create_token(user.id), "user": profile(user)}


@app.post("/api/v1/auth/signin", response_model=AuthResponse)
async def signin(payload: Credentials):
    if not SessionLocal:
        raise HTTPException(503, "Configure DATABASE_URL before signing in.")
    async with SessionLocal() as session:
        user = (await session.execute(select(User).where(User.email == payload.email.lower()))).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(401, "Email or password is incorrect.")
    return {"token": create_token(user.id), "user": profile(user)}


@app.post("/api/v1/analyses", response_model=AnalysisResponse, deprecated=True)
async def analyze(file: UploadFile = File(...), horizon: int = Form(12), category: str = Form("custom"), user_id: str = Depends(current_user_id)):
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(422, "Upload a .csv file.")
    try:
        result = run_analysis(await file.read(), horizon)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    result["source_name"] = file.filename or "uploaded.csv"
    result["category"] = category
    result["id"] = str(uuid4())
    if SessionLocal:
        async with SessionLocal() as session:
            session.add(AnalysisRecord(id=result["id"], source_name=result["source_name"], user_id=user_id, result=result))
            await session.commit()
    return result


@app.get("/api/v1/analyses/{analysis_id}", response_model=AnalysisResponse)
async def get_analysis(analysis_id: str, user_id: str = Depends(current_user_id)):
    if not SessionLocal:
        raise HTTPException(503, "DATABASE_URL is not configured; analysis history is unavailable.")
    async with SessionLocal() as session:
        record = (await session.execute(select(AnalysisRecord).where(AnalysisRecord.id == analysis_id, AnalysisRecord.user_id == user_id))).scalar_one_or_none()
    if not record:
        raise HTTPException(404, "Analysis not found.")
    return record.result


@app.post("/api/v1/analyses/{analysis_id}/briefing", response_model=BriefingResponse)
async def briefing(analysis_id: str, user_id: str = Depends(current_user_id)):
    if not SessionLocal:
        raise HTTPException(503, "DATABASE_URL is required to generate a saved-analysis briefing.")
    async with SessionLocal() as session:
        record = (await session.execute(select(AnalysisRecord).where(AnalysisRecord.id == analysis_id, AnalysisRecord.user_id == user_id))).scalar_one_or_none()
    if not record:
        raise HTTPException(404, "Analysis not found.")
    try:
        text, provider = await create_briefing(record.result)
        return {"briefing": text, "provider": provider}
    except Exception as exc:
        raise HTTPException(502, "OpenRouter could not generate a briefing. Check your key and selected model.") from exc
