"""In-memory store of Needs, Offers and Matches. OWNER: Person B.
Person A calls need_counts(); its signature is frozen.

Everything lives in module-level dicts, so it lasts as long as the server process.
"""

import threading
from collections import Counter
from typing import Dict, List, Optional, Union

from backend.ingest.feed import next_post
from backend.ingest.parser import parse
from backend.matching.routing import route
from backend.models import Match, Need, Offer, Post, ReviewItem

_needs: Dict[str, Need] = {}
_offers: Dict[str, Offer] = {}
_matches: Dict[str, Match] = {}
_reviews: Dict[str, ReviewItem] = {}

# FastAPI runs requests in parallel threads. Hold this lock for any read-plan-write
# sequence (matching, compare, escalate), or two runs can hand out the same capacity.
# Re-entrant so a locked function can call another locked function.
lock = threading.RLock()


def reset() -> None:
    _needs.clear()
    _offers.clear()
    _matches.clear()
    _reviews.clear()


def add_need(need: Need) -> Need:
    _needs[need.id] = need
    return need


def add_offer(offer: Offer) -> Offer:
    _offers[offer.id] = offer
    return offer


def add_item(item: Union[Need, Offer]) -> Union[Need, Offer]:
    """Store one parser output, whichever kind it is."""
    return add_need(item) if isinstance(item, Need) else add_offer(item)


def add_match(match: Match) -> Match:
    _matches[match.id] = match
    return match


def remove_match(match_id: str) -> None:
    del _matches[match_id]


def add_review(item: ReviewItem) -> ReviewItem:
    _reviews[item.id] = item
    return item


def get_need(need_id: str) -> Optional[Need]:
    return _needs.get(need_id)


def get_offer(offer_id: str) -> Optional[Offer]:
    return _offers.get(offer_id)


def get_match(match_id: str) -> Optional[Match]:
    return _matches.get(match_id)


def list_needs(event_id: str, status: Optional[str] = None) -> List[Need]:
    return [n for n in _needs.values()
            if n.event_id == event_id and (status is None or n.status == status)]


def list_offers(event_id: str, status: Optional[str] = None) -> List[Offer]:
    return [o for o in _offers.values()
            if o.event_id == event_id and (status is None or o.status == status)]


def list_matches(event_id: str) -> List[Match]:
    # Match has no event_id of its own; it belongs to its need's event.
    return [m for m in _matches.values()
            if m.need_id in _needs and _needs[m.need_id].event_id == event_id]


def list_reviews(event_id: str) -> List[ReviewItem]:
    def event_of(r: ReviewItem) -> Optional[str]:
        if r.need_id in _needs:
            return _needs[r.need_id].event_id
        if r.offer_id in _offers:
            return _offers[r.offer_id].event_id
        return None

    return [r for r in _reviews.values() if event_of(r) == event_id]


def remove_review(review_id: str) -> None:
    del _reviews[review_id]


def clear_reviews(event_id: str, reason: str) -> None:
    """Drop this event's review items with this reason (used to refresh weak-fit flags)."""
    for r in list_reviews(event_id):
        if r.reason == reason:
            del _reviews[r.id]


def remaining_capacity(offer_id: str) -> int:
    """Offer capacity minus units already used by its matches (proposed or claimed)."""
    used = sum(m.units for m in _matches.values() if m.offer_id == offer_id)
    return _offers[offer_id].capacity - used


def need_counts(event_id: str) -> Dict[str, int]:
    """Number of Needs received per community for this event (all statuses)."""
    with lock:  # called from A's routes, which run in other threads
        return dict(Counter(n.community for n in _needs.values() if n.event_id == event_id))


def ingest(item: Union[Need, Offer]) -> Union[Need, Offer]:
    """Route one parsed item (escalation / review) and store it with its review, if any."""
    review = route(item)
    if review:
        add_review(review)
    return add_item(item)


def seed(event_id: str, n: int) -> List[Post]:
    """Pull n posts from the synthetic feed, parse, route and store the results."""
    posts = []
    for _ in range(n):
        post = next_post(event_id)
        for item in parse(post):
            ingest(item)
        posts.append(post)
    return posts
