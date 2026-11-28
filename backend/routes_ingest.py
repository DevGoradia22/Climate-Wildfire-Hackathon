"""HTTP routes for ingest, map, quiet communities and insights. OWNER: Person A."""

import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Union
from uuid import uuid4

from fastapi import APIRouter
from pydantic import BaseModel, Field

from backend import geo, insights
from backend.ingest import feed, parser
from backend.matching.store import need_counts
from backend.models import Channel, DEMO_EVENT, Need, Offer, Post

router = APIRouter(tags=["ingest"])

_STATIC_DIR = Path(__file__).resolve().parent / "static"

_QUIET_COMMUNITY_NOTE = (
    "No reports, may need checking. Contact a coordinator, do not travel into the fire zone."
)


class IngestRequest(BaseModel):
    text: str = Field(..., min_length=1)
    channel: Channel = "intake_form"
    event_id: str = DEMO_EVENT


def _load_perimeter(event_id: str) -> Optional[Dict[str, Any]]:
    path = _STATIC_DIR / f"perimeter_{event_id}.min.geojson"
    if not path.exists():
        return None
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def _is_quiet(role: str, distance_band: str, needs_received: int) -> bool:
    return (
        role == "evacuated"
        and distance_band in ("inside_or_adjacent", "0-25km")
        and needs_received <= 1
    )


@router.post("/ingest")
def ingest_post(payload: IngestRequest) -> List[Union[Need, Offer]]:
    """Parse raw submitted text into structured Need/Offer objects (without storing)."""
    post = Post(
        id=f"post_ingest_{uuid4().hex[:8]}",
        event_id=payload.event_id,
        channel=payload.channel,
        text=payload.text,
    )
    return parser.parse(post)


@router.get("/feed/peek")
def peek_feed(event_id: str = DEMO_EVENT) -> Dict[str, Any]:
    """Preview the next synthetic feed post and its parse without advancing the cursor."""
    post = feed.peek_post(event_id)
    parsed = parser.parse(post)
    return {
        "post": post.model_dump(exclude={"truth"}),
        "parsed": parsed,
    }


@router.get("/events/{event_id}/map")
def get_event_map(event_id: str) -> Dict[str, Any]:
    """Return simplified fire perimeter (or null + note) and community markers."""
    perimeter = _load_perimeter(event_id)
    counts = need_counts(event_id)
    communities = []
    for info in geo.event_communities(event_id):
        received = counts.get(info.name, 0)
        entry = info.model_dump()
        entry["needs_received"] = received
        entry["quiet"] = _is_quiet(info.role, info.distance_band, received)
        communities.append(entry)

    note: Optional[str] = None
    if perimeter is None:
        if event_id == "bc_2026_summerland":
            note = "No fire perimeter available for bc_2026_summerland (NBAC has no 2026 release)."
        else:
            note = f"No simplified fire perimeter file available for {event_id}."

    return {
        "event_id": event_id,
        "perimeter": perimeter,
        "note": note,
        "communities": communities,
    }


@router.get("/events/{event_id}/quiet-communities")
def get_quiet_communities(event_id: str) -> List[Dict[str, Any]]:
    """Evacuated communities near/in the fire zone with 0 or 1 Needs received."""
    counts = need_counts(event_id)
    quiet_list: List[Dict[str, Any]] = []
    for info in geo.event_communities(event_id):
        received = counts.get(info.name, 0)
        if _is_quiet(info.role, info.distance_band, received):
            quiet_list.append(
                {
                    "community": info.name,
                    "distance_band": info.distance_band,
                    "needs_received": received,
                    "access_barrier": round(geo.access_barrier(info.name, event_id), 4),
                    "note": _QUIET_COMMUNITY_NOTE,
                }
            )
    quiet_list.sort(key=lambda item: item["access_barrier"], reverse=True)
    return quiet_list


@router.get("/insights/summary")
def get_insights_summary(event_id: Optional[str] = None) -> Dict[str, Any]:
    """Real-data aggregate counts by direction, aid type, urgency, and date_week."""
    return insights.summary(event_id=event_id)


@router.get("/insights/coverage")
def get_insights_coverage() -> Dict[str, Any]:
    """Per-event real-data row counts vs evacuated community counts."""
    return insights.coverage()
