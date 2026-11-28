"""App entry point. Shared and frozen: only includes the two routers.

Run from the repo root: uvicorn backend.app:app --reload
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend import routes_ingest, routes_match

app = FastAPI(title="Wildfire Mutual Aid Backend")

# The frontend runs on a different port during the hackathon.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(routes_ingest.router)
app.include_router(routes_match.router)


@app.get("/health")
def health() -> dict:
    return {"ok": True}
