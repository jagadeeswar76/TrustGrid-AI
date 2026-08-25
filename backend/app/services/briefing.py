import httpx
from ..config import settings


async def create_briefing(result: dict) -> tuple[str, str]:
    if not settings.openrouter_api_key:
        return "Connect an OpenRouter API key to generate an AI operator briefing from this analysis.", "not_configured"
    facts = {key: result[key] for key in ["operator_trust_score", "trust_level", "confidence_drift_index", "interval_coverage", "mean_absolute_error", "feature_attributions"]}
    payload = {"model": settings.openrouter_model, "messages": [{"role": "system", "content": "You are a renewable-grid operations analyst. Give a concise, factual briefing using only supplied metrics. Do not invent data or claim safety certification."}, {"role": "user", "content": f"Analyze this TrustGrid result: {facts}"}]}
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post("https://openrouter.ai/api/v1/chat/completions", headers={"Authorization": f"Bearer {settings.openrouter_api_key}", "Content-Type": "application/json"}, json=payload)
        response.raise_for_status()
    return response.json()["choices"][0]["message"]["content"], "openrouter"
