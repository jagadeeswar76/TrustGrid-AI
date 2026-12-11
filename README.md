# TrustGrid AI

An input-driven renewable-energy decision platform. TrustGrid runs live operating inputs through a pre-trained reference inference model, calibrates a prediction interval, tracks explanation drift, and produces an Operator Trust Score (OTS) without exposing dataset upload in the product interface.

It implements the project abstract's central idea: a forecast is only useful when an operator can understand its uncertainty and know when that explanation has become less dependable.

## What is real vs. configured

- Live forecasts, intervals, CDI, OTS, and feature attributions are computed from the operating inputs submitted to the inference API.
- The bundled model is an inference-ready reference profile for product evaluation. Replace it with a validated organization model artifact before operational production use.
- Every prediction is associated with the authenticated operator ID and is available only through that user's event center and trust reports.
- History is stored in your Neon Postgres database when `DATABASE_URL` is configured.
- The AI briefing calls OpenRouter only after `OPENROUTER_API_KEY` is configured. Without it, the interface clearly says that an AI briefing is unavailable; it does not fabricate one.
- There is intentionally no seeded data, invented performance number, or fake testimonial.

## Inference inputs

The live console accepts capacity, irradiance, wind speed, temperature, cloud cover, battery state of charge, grid demand, asset type, and forecast horizon. Inputs are validated at the API boundary and no operational dataset is uploaded through the browser.

## Local setup

1. Copy `.env.example` to `.env`, then add your Neon connection string and optionally your OpenRouter key. Paste Neon’s normal `postgresql://...` connection string; the backend automatically selects the Psycopg async driver.
2. Start the backend:

   ```bash
   cd backend
   python -m venv .venv
   .venv\\Scripts\\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload
   ```

3. In another terminal, start the frontend:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

Open `http://localhost:5173`.

## Client demo and test workflow

1. Create a new operator account or sign in with an existing one.
2. The Overview generates an authenticated baseline forecast automatically.
3. Open **Live inference** and change irradiance, wind speed, temperature, cloud cover, battery state, demand, capacity, or horizon. Each change creates a fresh API response and saved user-owned run.
4. Open **Scenario lab** and run a three-way comparison for baseline, cloud-front shock, and peak-demand stress.
5. Use **Event center** to inspect that user's activity and **Trust reports** to see persisted trust, drift, and coverage trends.

## Docker

Create `.env` first, then run:

```bash
docker compose up --build
```

The frontend is served at `http://localhost:5173`; the API docs are at `http://localhost:8000/docs`.

## Repository layout

```text
TrustGrid-AI/
├── backend/       FastAPI, forecasting, conformal-style intervals, Neon persistence
├── frontend/      React + TypeScript + Tailwind + Framer Motion dashboard
├── docker-compose.yml
└── .env.example
```

## API surface

- `POST /api/v1/analyses` - deprecated compatibility route for earlier prototype clients
- `GET /api/v1/analyses/{id}` - retrieves a persisted analysis
- `POST /api/v1/analyses/{id}/briefing` - generates an OpenRouter operator briefing
- `GET /api/v1/model/status` - reports inference readiness and model version
- `POST /api/v1/predict` - runs authenticated real-time inference from operating inputs
- `GET /api/v1/auth/me` - validates the current signed-in operator session
- `GET /api/v1/predictions` - returns only the authenticated operator's saved prediction history

## Notes on the model

The backend fits a regularized linear model with lagged generation, hour-of-day, and supplied numerical weather/context signals. Holdout residuals create a conformal-style calibrated interval. CDI measures the normalized change between recent and baseline feature-attribution vectors; OTS combines interval calibration, explanation stability, and residual quality. This is a practical, inspectable baseline, not a claim of utility-grade operational certification.
## Author
- **Chamala Jagadeeswara Reddy** — B.Tech CSE (AI & ML), Kalasalingam University
-  **Kowshik Reddy** — B.Tech CSE (AI & ML), Kalasalingam University
