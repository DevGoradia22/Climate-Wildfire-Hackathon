"""HTTP routes for needs, offers, matching and coordinator views. OWNER: Person B."""

import functools
import uuid
from collections import defaultdict
from typing import List, Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from backend import geo
from backend.ingest.feed import next_post
from backend.ingest.parser import parse
from backend.matching import matcher, store
from backend.matching.scoring import HIGH_BARRIER, is_health, priority
from backend.models import DEMO_EVENT, AidType, HealthFlag, Need, Offer, ReviewItem, Urgency

router = APIRouter(tags=["match"])

Mode = Literal["optimal", "greedy"]


class NeedIn(BaseModel):
    """What a person (or someone on their behalf) fills in. The server adds id and status."""

    event_id: str = DEMO_EVENT
    community: str
    aid_type: AidType
    urgency: Urgency
    household_size: int = Field(1, ge=1)
    needs_accessible: bool = False
    health_flags: List[HealthFlag] = []
    submitted_by_proxy: bool = False


class OfferIn(BaseModel):
    event_id: str = DEMO_EVENT
    community: str
    aid_types: List[AidType] = Field(..., min_length=1)
    capacity: int = Field(1, ge=1)
    accessible: bool = False


def _locked(fn):
    """Run the whole request while holding the store lock (see store.lock)."""
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        with store.lock:
            return fn(*args, **kwargs)
    return wrapper


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def _review_for(item_id: str, event_id: str) -> Optional[ReviewItem]:
    return next((r for r in store.list_reviews(event_id) if item_id in (r.need_id, r.offer_id)), None)


def _ingest_and_match(item):
    store.ingest(item)
    new = matcher.run(item.event_id)
    return {"item": item, "review": _review_for(item.id, item.event_id), "new_matches": new}


@router.post("/needs")
@_locked
def create_need(body: NeedIn):
    nid = _new_id("n")
    return _ingest_and_match(Need(id=nid, household_id=nid, **body.model_dump()))


@router.post("/offers")
@_locked
def create_offer(body: OfferIn):
    return _ingest_and_match(Offer(id=_new_id("o"), **body.model_dump()))


@router.get("/needs")
@_locked
def list_needs(event_id: str = DEMO_EVENT, status: Optional[str] = None) -> List[Need]:
    return store.list_needs(event_id, status)


@router.get("/offers")
@_locked
def list_offers(event_id: str = DEMO_EVENT, status: Optional[str] = None) -> List[Offer]:
    return store.list_offers(event_id, status)


@router.get("/matches")
@_locked
def list_matches(event_id: str = DEMO_EVENT):
    """Matches with both communities attached, so the map can draw a line per match."""
    out = []
    for m in store.list_matches(event_id):
        need, offer = store.get_need(m.need_id), store.get_offer(m.offer_id)
        out.append({**m.model_dump(), "aid_type": need.aid_type,
                    "need_community": need.community, "offer_community": offer.community})
    return out


@router.post("/match/run")
@_locked
def run_matching(event_id: str = DEMO_EVENT, mode: Mode = "optimal"):
    return matcher.run(event_id, mode)


@router.get("/match/compare")
@_locked
def compare_matching(event_id: str = DEMO_EVENT):
    return matcher.compare(event_id)


@router.get("/queue")
@_locked
def action_queue(event_id: str = DEMO_EVENT):
    """What a coordinator should do next. Order: clinical escalations, then offers waiting
    for a parse check (they hold back supply), then needs by priority."""
    proposed = {m.need_id: m for m in store.list_matches(event_id) if m.status == "proposed"}
    items = []
    for need in store.list_needs(event_id):
        review = _review_for(need.id, event_id)
        if need.status == "escalated":
            action, rank = "Call formal health services", 0
        elif need.status == "in_review":
            action, rank = "Check the parse against the original post, then approve", 2
        elif need.status == "open":
            action, rank = "Find or recruit an offer", 2
        elif need.id in proposed:
            action, rank = "Confirm and claim the proposed match", 2
        else:
            continue  # claimed: nothing left to do
        items.append({
            "kind": "need", "item": need, "priority": round(priority(need), 3), "rank": rank,
            "action": action, "note": review.note if review else None,
            "match": proposed.get(need.id),
        })
    for r in store.list_reviews(event_id):
        if r.offer_id and r.reason == "low_confidence":
            items.append({
                "kind": "offer", "item": store.get_offer(r.offer_id), "priority": None, "rank": 1,
                "action": "Check the parse against the original post, then approve",
                "note": r.note, "match": None,
            })
    items.sort(key=lambda i: (i["rank"], -(i["priority"] or 0)))
    for i in items:
        del i["rank"]
    return items


@router.get("/gaps")
@_locked
def gaps(event_id: str = DEMO_EVENT):
    """Unmet needs (open or in review) by community and aid type. Escalated needs are
    counted separately because they belong to formal services, not mutual aid."""
    cells = defaultdict(lambda: {"needs": 0, "people": 0})
    for need in store.list_needs(event_id):
        if need.status in ("open", "in_review"):
            cell = cells[(need.community, need.aid_type)]
            cell["needs"] += 1
            cell["people"] += need.household_size
    rows = [{"community": c, "aid_type": a, **v} for (c, a), v in cells.items()]
    rows.sort(key=lambda r: -r["people"])
    return {"gaps": rows, "escalated_to_formal_services": len(store.list_needs(event_id, "escalated"))}


@router.get("/equity")
@_locked
def equity(event_id: str = DEMO_EVENT):
    """Share of needs served, by access-barrier bucket and by health vs non-health.
    Escalated needs are left out of the shares and reported on their own."""
    def bucket(need: Need) -> str:
        b = geo.access_barrier(need.community, event_id)
        return "high" if b >= HIGH_BARRIER else "low" if b < 0.3 else "mid"

    groups = defaultdict(lambda: {"served": 0, "total": 0})
    needs = [n for n in store.list_needs(event_id) if n.status != "escalated"]
    for n in needs:
        served = n.status in ("matched", "claimed")
        for key in (f"barrier_{bucket(n)}", "health" if is_health(n) else "non_health"):
            groups[key]["total"] += 1
            groups[key]["served"] += served
    return {
        "groups": {k: {**v, "share": round(v["served"] / v["total"], 3)} for k, v in groups.items()},
        "escalated_to_formal_services": len(store.list_needs(event_id, "escalated")),
    }


@router.post("/matches/{match_id}/claim")
@_locked
def claim_match(match_id: str):
    match = store.get_match(match_id)
    if match is None:
        raise HTTPException(404, "match not found")
    match.status = "claimed"
    store.get_need(match.need_id).status = "claimed"
    return match


@router.post("/needs/{need_id}/escalate")
@_locked
def escalate_need(need_id: str):
    """Coordinator sends a need to formal services. Any match it had is released."""
    need = store.get_need(need_id)
    if need is None:
        raise HTTPException(404, "need not found")
    for m in store.list_matches(need.event_id):
        if m.need_id == need_id:
            store.remove_match(m.id)
            offer = store.get_offer(m.offer_id)
            if offer.status == "exhausted":
                offer.status = "open"
    need.status = "escalated"
    store.add_review(ReviewItem(id=f"rev_{need_id}", need_id=need_id, reason="clinical_escalation",
                                note="Escalated by a coordinator to formal services."))
    # Re-match so the freed offer goes to someone else; this also clears the old weak-fit note.
    matcher.run(need.event_id)
    return need


@router.post("/reviews/{item_id}/approve")
@_locked
def approve_parse(item_id: str):
    """A coordinator checked a low-confidence parse and it is right: release it to matching."""
    item = store.get_need(item_id) or store.get_offer(item_id)
    review = item and _review_for(item_id, item.event_id)
    if review is None or review.reason != "low_confidence":
        raise HTTPException(404, "no parse waiting for review with this id")
    store.remove_review(review.id)
    item.parse_confidence = 1.0  # checked by a person
    if isinstance(item, Need):
        item.status = "open"
    return {"item": item, "new_matches": matcher.run(item.event_id)}


@router.post("/tick")
@_locked
def tick(event_id: str = DEMO_EVENT):
    """Live demo: the next synthetic post arrives, is parsed, routed and matched."""
    post = next_post(event_id)
    items = parse(post)
    for item in items:
        store.ingest(item)
    new_matches = matcher.run(event_id)  # before reading reviews, so weak-fit flags are included
    return {
        "post": post.model_dump(exclude={"truth"}),  # the answer key never leaves the server
        "items": items,
        "reviews": [r for r in (_review_for(i.id, event_id) for i in items) if r],
        "new_matches": new_matches,
    }


@router.post("/reset")
@_locked
def reset(event_id: str = DEMO_EVENT, seed: int = Query(0, ge=0)):
    """Clear all data, then load `seed` synthetic posts and run optimal matching."""
    store.reset()
    store.seed(event_id, seed)
    matches = matcher.run(event_id)
    return {"needs": len(store.list_needs(event_id)), "offers": len(store.list_offers(event_id)),
            "matches": len(matches), "reviews": len(store.list_reviews(event_id))}
