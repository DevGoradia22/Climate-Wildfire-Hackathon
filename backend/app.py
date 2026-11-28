"""App entry point: the two routers, plus the dashboard served at /board/.

Run from the repo root: uvicorn backend.app:app --reload
"""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend import routes_ingest, routes_match
from backend.models import DEMO_EVENT


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # The board opens with the demo already loaded, so nobody has to press a button first.
    routes_match.reset(event_id=DEMO_EVENT, seed=routes_match.DEMO_POSTS)
    yield


app = FastAPI(title="Wildfire Mutual Aid Backend", lifespan=lifespan)

# The frontend runs on a different port during the hackathon.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

app.include_router(routes_ingest.router)
app.include_router(routes_match.router)


@app.get("/health")
def health() -> dict:
    return {"ok": True}


# Same origin as the API, so the dashboard needs no configuration.
app.mount("/board", StaticFiles(directory=Path(__file__).resolve().parent.parent / "ember-relief-hub",
                                html=True), name="board")
