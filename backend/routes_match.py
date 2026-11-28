"""HTTP routes for needs, offers, matching and the community board. OWNER: Person B.

There is no coordinator. Helpers accept or decline the matches suggested to them, the
person who asked confirms, and anyone can flag a medical need or report spam.
"""

import functools
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from backend import geo, outages, population
from backend.ingest.feed import next_post, reset_feed
from backend.ingest.parser import parse
from backend.matching import matcher, store
from backend.matching.routing import is_unverified
from backend.matching.scoring import HIGH_BARRIER, breakdown, is_health
from backend.models import DEMO_EVENT, AidType, HealthFlag, Match, Need, Offer, ReviewItem, Urgency

router = APIRouter(tags=["match"])

Mode = Literal["optimal", "greedy"]

REPORT_LIMIT = 3  # spam reports before an item is hidden
DEMO_POSTS = 60  # loaded at startup and by "Reset demo"; the feed has 80, so 20 more arrive live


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


class HelperIn(BaseModel):
    """Who is helping, as they want it shown in the help log (a first name or initials)."""

    helper: str = Field("A helper", min_length=1, max_length=40)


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


def _notes_for(item_id: str, event_id: str) -> List[ReviewItem]:
    return [r for r in store.list_reviews(event_id) if item_id in (r.need_id, r.offer_id)]


def _match_of(need_id: str, event_id: str) -> Optional[Match]:
    return next((m for m in store.list_matches(event_id) if m.need_id == need_id), None)


def _state(need: Need, match: Optional[Match]) -> str:
    """One plain-language line for where this need stands."""
    if need.status == "escalated":
        return "Needs medical services, not a volunteer"
    if need.status == "resolved":
        return "Resolved"
    if match is None:
        helper = store.get_helper(need.id)
        return f"{helper} is helping" if need.status == "claimed" and helper else "Waiting for a helper"
    if match.status == "proposed":
        return "Helper suggested, waiting for them to accept"
    if not match.requester_confirmed:
        return "Helper accepted, waiting for the person to confirm"
    return "Helper accepted and confirmed"


def _need_card(need: Need) -> dict:
    """Everything a screen needs to show one need: why it ranks where it does, its match,
    notes (medical, unverified, no offer yet) and the original post text if there is one."""
    match = _match_of(need.id, need.event_id)
    post = store.get_post(need.source_post_id)
    return {
        "need": need,
        "priority": breakdown(need),
        "unverified": is_unverified(need),
        "state": _state(need, match),
        "helper": store.get_helper(need.id),
        "notes": [r.note for r in _notes_for(need.id, need.event_id)],
        "post_text": post.text if post else None,
        "match": None if match is None else {
            **match.model_dump(), "offer_community": store.get_offer(match.offer_id).community},
    }


def _release_matches(event_id: str, need_id: Optional[str] = None, offer_id: Optional[str] = None):
    """Remove every match of this need or offer and reopen whatever it held."""
    for m in store.list_matches(event_id):
        if m.need_id == need_id or m.offer_id == offer_id:
            store.remove_match(m.id)
            need, offer = store.get_need(m.need_id), store.get_offer(m.offer_id)
            if need.status in ("matched", "claimed"):
                need.status = "open"
                store.set_helper(need.id, None)
            if offer.status == "exhausted":
                offer.status = "open"


def _ingest_and_match(item):
    store.ingest(item)
    new = matcher.run(item.event_id)
    return {"item": item, "notes": [r.note for r in _notes_for(item.id, item.event_id)],
            "new_matches": new}


def _get_need(need_id: str) -> Need:
    need = store.get_need(need_id)
    if need is None:
        raise HTTPException(404, "need not found")
    return need


def _get_match(match_id: str) -> Match:
    match = store.get_match(match_id)
    if match is None:
        raise HTTPException(404, "match not found (it may have been re-planned; refetch)")
    return match


# --- posting -------------------------------------------------------------------------

@router.post("/needs")
@_locked
def create_need(body: NeedIn):
    nid = _new_id("n")
    return _ingest_and_match(Need(id=nid, household_id=nid, **body.model_dump()))


@router.post("/offers")
@_locked
def create_offer(body: OfferIn):
    return _ingest_and_match(Offer(id=_new_id("o"), **body.model_dump()))


@router.post("/tick")
@_locked
def tick(event_id: str = DEMO_EVENT):
    """Live demo: the next synthetic post arrives, is parsed, routed and matched."""
    post = store.add_post(next_post(event_id))
    items = [store.ingest(item) for item in parse(post)]
    new_matches = matcher.run(event_id)  # before reading notes, so weak-fit notes are included
    return {
        "post": post.model_dump(exclude={"truth"}),  # the answer key never leaves the server
        "items": items,
        "notes": [r for i in items for r in _notes_for(i.id, event_id)],
        "new_matches": new_matches,
    }


@router.post("/reset")
@_locked
def reset(event_id: str = DEMO_EVENT, seed: int = Query(0, ge=0)):
    """Clear all data, restart the synthetic feed from its first post, then load `seed`
    posts and run optimal matching."""
    store.reset()
    reset_feed(event_id)
    store.seed(event_id, seed)
    matches = matcher.run(event_id)
    return {"needs": len(store.list_needs(event_id)), "offers": len(store.list_offers(event_id)),
            "matches": len(matches)}


# --- community board -------------------------------------------------------------------

@router.get("/priority")
@_locked
def priority_board(event_id: str = DEMO_EVENT):
    """Public ranked list of needs. Medical needs on top (they go to formal services), then
    everyone still waiting or with a suggested helper by priority, then ones someone is
    helping. Resolved needs (see /log) and needs hidden as spam are left out."""
    cards = [_need_card(n) for n in store.list_needs(event_id) if n.status not in ("hidden", "resolved")]

    def order(card):
        need = card["need"]
        group = 0 if need.status == "escalated" else 2 if need.status == "claimed" else 1
        return group, -card["priority"]["priority"]

    return sorted(cards, key=order)


@router.get("/needs/{need_id}")
@_locked
def need_status(need_id: str):
    """The 'I need help' view: where one need stands and who is helping."""
    return _need_card(_get_need(need_id))


@router.get("/suggestions")
@_locked
def suggestions(offer_id: str):
    """The 'I can help' view: needs the matcher picked for this offer, best first."""
    offer = store.get_offer(offer_id)
    if offer is None:
        raise HTTPException(404, "offer not found")
    cards = []
    for m in store.list_matches(offer.event_id):
        if m.offer_id == offer_id:
            card = _need_card(store.get_need(m.need_id))
            card["reason"] = m.reason
            cards.append(card)
    cards.sort(key=lambda c: -c["priority"]["priority"])
    return {"offer": offer, "remaining_capacity": store.remaining_capacity(offer_id),
            "suggestions": cards}


@router.post("/matches/{match_id}/accept")
@_locked
def accept_match(match_id: str, body: Optional[HelperIn] = None):
    """The helper says yes. An accepted match is never re-planned."""
    match = _get_match(match_id)
    match.status = "claimed"
    store.get_need(match.need_id).status = "claimed"
    store.set_helper(match.need_id, body.helper if body else None)
    return match


@router.post("/needs/{need_id}/help")
@_locked
def help_need(need_id: str, body: HelperIn):
    """Someone says "I'll help" straight from the board, without posting an offer. Any
    suggested (not yet accepted) match is released so its offer can go to someone else."""
    need = _get_need(need_id)
    if need.status in ("escalated", "hidden", "resolved"):
        raise HTTPException(409, f"this need can't take a helper (it is {need.status})")
    if need.status == "claimed":
        raise HTTPException(409, f"{store.get_helper(need_id) or 'someone'} is already helping")
    _release_matches(need.event_id, need_id=need_id)
    need.status = "claimed"
    store.set_helper(need_id, body.helper)
    matcher.run(need.event_id)
    return _need_card(need)


@router.post("/needs/{need_id}/resolve")
@_locked
def resolve_need(need_id: str, body: HelperIn):
    """The help happened. The need leaves the board and goes into the help log."""
    need = _get_need(need_id)
    if need.status in ("escalated", "hidden", "resolved"):
        raise HTTPException(409, f"this need can't be resolved here (it is {need.status})")
    match = _match_of(need_id, need.event_id)
    accepted = match is not None and match.status == "claimed"
    if match is not None and not accepted:
        _release_matches(need.event_id, need_id=need_id)  # a suggestion nobody acted on
    helper = store.get_helper(need_id) or body.helper
    if accepted and not store.get_helper(need_id):
        helper = f"Helper from {store.get_offer(match.offer_id).community}"
    need.status = "resolved"
    entry = store.add_log({
        "event_id": need.event_id, "need_id": need.id, "aid_type": need.aid_type,
        "community": need.community, "household_size": need.household_size, "helper": helper,
        "how": "accepted a suggested match" if accepted else "helped directly from the board",
        "resolved_by": body.helper, "resolved_at": datetime.now(timezone.utc).isoformat(),
        "source_post_id": need.source_post_id,
    })
    matcher.run(need.event_id)
    return entry


@router.get("/log")
@_locked
def help_log(event_id: str = DEMO_EVENT):
    """Completed requests, newest first."""
    return store.list_log(event_id)


@router.get("/posts/{post_id}")
@_locked
def get_post(post_id: str):
    """The original post a need or offer came from (synthetic in the demo)."""
    post = store.get_post(post_id)
    if post is None:
        raise HTTPException(404, "post not found")
    return post.model_dump(exclude={"truth"})


@router.get("/events/{event_id}/outages")
@_locked
def outage_report(event_id: str):
    """Communities with no phone or internet service, from the (sample) telecom outage report."""
    return outages.outages(event_id, store.need_counts(event_id))


@router.post("/matches/{match_id}/decline")
@_locked
def decline_match(match_id: str):
    """The helper says no. This pair is never suggested again and the need is re-matched."""
    match = _get_match(match_id)
    need = store.get_need(match.need_id)
    store.decline(match.need_id, match.offer_id)
    _release_matches(need.event_id, need_id=need.id)
    return {"need": need, "new_matches": matcher.run(need.event_id)}


@router.post("/matches/{match_id}/confirm")
@_locked
def confirm_match(match_id: str):
    """The person who asked confirms they still need it. That also verifies an unclear parse."""
    match = _get_match(match_id)
    match.requester_confirmed = True
    need = store.get_need(match.need_id)
    if is_unverified(need):
        need.parse_confidence = 1.0
        store.clear_item_notes(need.id, "low_confidence")
    return match


@router.post("/needs/{need_id}/escalate")
@_locked
def escalate_need(need_id: str):
    """Anyone can flag a need as medical. It only ever moves toward formal services:
    its match is released and the freed offer goes to someone else."""
    need = _get_need(need_id)
    _release_matches(need.event_id, need_id=need_id)
    need.status = "escalated"
    store.set_helper(need_id, None)
    store.add_review(ReviewItem(id=f"rev_{need_id}", need_id=need_id, reason="clinical_escalation",
                                note="Flagged by the community as needing medical services."))
    matcher.run(need.event_id)
    return need


@router.post("/needs/{need_id}/report")
@_locked
def report_need(need_id: str):
    """Spam report. After REPORT_LIMIT reports the need is hidden and anything it held is freed."""
    need = _get_need(need_id)
    count = store.report(need_id)
    if count >= REPORT_LIMIT and need.status != "hidden":
        _release_matches(need.event_id, need_id=need_id)
        need.status = "hidden"
        matcher.run(need.event_id)
    return {"reports": count, "hidden": need.status == "hidden"}


@router.post("/offers/{offer_id}/report")
@_locked
def report_offer(offer_id: str):
    """Spam report. After REPORT_LIMIT reports the offer is withdrawn and its needs re-matched."""
    offer = store.get_offer(offer_id)
    if offer is None:
        raise HTTPException(404, "offer not found")
    count = store.report(offer_id)
    if count >= REPORT_LIMIT and offer.status != "withdrawn":
        _release_matches(offer.event_id, offer_id=offer_id)
        offer.status = "withdrawn"
        matcher.run(offer.event_id)
    return {"reports": count, "hidden": offer.status == "withdrawn"}


# --- lists and overview ----------------------------------------------------------------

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


@router.get("/events/{event_id}/population")
def population_estimates(event_id: str):
    """Rough residents per community (sample data), for ranking quiet communities by people
    at stake. No lock needed: it reads a fixed file, not the store."""
    return population.estimates(event_id)


@router.get("/gaps")
@_locked
def gaps(event_id: str = DEMO_EVENT):
    """Needs still waiting, by community and aid type. Medical needs are counted
    separately because they belong to formal services, not mutual aid."""
    cells = defaultdict(lambda: {"needs": 0, "people": 0})
    for need in store.list_needs(event_id, "open"):
        cell = cells[(need.community, need.aid_type)]
        cell["needs"] += 1
        cell["people"] += need.household_size
    rows = [{"community": c, "aid_type": a, **v} for (c, a), v in cells.items()]
    rows.sort(key=lambda r: -r["people"])
    return {"gaps": rows, "escalated_to_formal_services": len(store.list_needs(event_id, "escalated"))}


@router.get("/equity")
@_locked
def equity(event_id: str = DEMO_EVENT):
    """Share of needs served, by how hard the community is to reach and by health vs other.
    Medical needs and spam are left out of the shares."""
    def bucket(need: Need) -> str:
        b = geo.access_barrier(need.community, event_id)
        return "high" if b >= HIGH_BARRIER else "low" if b < 0.3 else "mid"

    groups = defaultdict(lambda: {"served": 0, "total": 0})
    for n in store.list_needs(event_id):
        if n.status in ("escalated", "hidden"):
            continue
        served = n.status in ("matched", "claimed", "resolved")
        for key in (f"barrier_{bucket(n)}", "health" if is_health(n) else "non_health"):
            groups[key]["total"] += 1
            groups[key]["served"] += served
    return {
        "groups": {k: {**v, "share": round(v["served"] / v["total"], 3)} for k, v in groups.items()},
        "escalated_to_formal_services": len(store.list_needs(event_id, "escalated")),
    }
