"""B5: pick which needs get which offers. OWNER: Person B.

Two modes over the same feasible pairs:
- optimal: choose all pairs at once to maximise total score (an integer program, solved
  with scipy's milp). This can leave a nearby offer for a later, more urgent need.
- greedy: first come, first served; each need in arrival order takes its best offer.
"""

import uuid
from typing import Dict, List, NamedTuple

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from backend import geo
from backend.matching import rules, store
from backend.matching.scoring import HIGH_BARRIER, fit, is_health, score
from backend.models import Match, Need, Offer, ReviewItem

WEAK_FIT_RATIO = 0.25


class Pair(NamedTuple):
    need: Need
    offer: Offer
    score: float


def candidate_pairs(event_id: str) -> List[Pair]:
    needs = store.list_needs(event_id, "open")
    offers = store.list_offers(event_id, "open")
    return [Pair(n, o, score(n, o)) for n in needs for o in offers if rules.feasible(n, o)]


def plan_optimal(event_id: str) -> List[Pair]:
    pairs = candidate_pairs(event_id)
    if not pairs:
        return []
    need_ids = sorted({p.need.id for p in pairs})
    offer_ids = sorted({p.offer.id for p in pairs})
    rows = []  # one row per need (≤ 1 offer), then one per offer (units ≤ capacity)
    for nid in need_ids:
        rows.append([1.0 if p.need.id == nid else 0.0 for p in pairs])
    for oid in offer_ids:
        rows.append([float(p.need.household_size) if p.offer.id == oid else 0.0 for p in pairs])
    upper = [1.0] * len(need_ids) + [float(store.remaining_capacity(o)) for o in offer_ids]

    result = milp(
        c=-np.array([p.score for p in pairs]),  # milp minimises, we want max score
        constraints=LinearConstraint(np.array(rows), -np.inf, np.array(upper)),
        integrality=np.ones(len(pairs)),
        bounds=Bounds(0, 1),
    )
    if not result.success:
        raise RuntimeError(f"matching solver failed: {result.message}")
    return [p for p, x in zip(pairs, result.x) if x > 0.5]


def plan_greedy(event_id: str) -> List[Pair]:
    by_need: Dict[str, List[Pair]] = {}
    for p in candidate_pairs(event_id):
        by_need.setdefault(p.need.id, []).append(p)
    left = {}
    chosen = []
    for options in sorted(by_need.values(), key=lambda ps: ps[0].need.created_at):
        need = options[0].need
        for p in sorted(options, key=lambda p: (fit(need, p.offer), p.score), reverse=True):
            cap = left.setdefault(p.offer.id, store.remaining_capacity(p.offer.id))
            if cap >= need.household_size:
                left[p.offer.id] = cap - need.household_size
                chosen.append(p)
                break
    return chosen


PLANNERS = {"optimal": plan_optimal, "greedy": plan_greedy}


# Coordinator-facing names where the vocabulary value reads badly with "_" swapped for " ".
AID_LABELS = {
    "food_water": "food and water",
    "supplies_goods": "supplies",
    "chronic_care_medication": "medication refill",
    "mobility_disability_support": "mobility support",
    "information_navigation": "information",
    "emotional_social_support": "emotional support",
    "medical_health": "medical help",
    "equipment_tools": "equipment",
}


def aid_label(aid_type: str) -> str:
    return AID_LABELS.get(aid_type, aid_type.replace("_", " "))


def reason(need: Need, offer: Offer, left_after: int) -> str:
    tier = geo.community_tier(need.community, offer.community, need.event_id)
    flags = [f.replace("_", " ") for f in need.health_flags]
    detail = ", ".join([need.urgency.replace("_", " ")] + flags)
    who = f"household of {need.household_size}" if need.household_size > 1 else "1 person"
    return (f"{aid_label(need.aid_type).capitalize()} need in {need.community} "
            f"({detail}, {who}) matched to an offer in {offer.community} ({tier}); "
            f"{left_after} of {offer.capacity} left.")


def _release_proposed(event_id: str) -> List[Match]:
    """Take every proposed (not yet claimed) match out of the store and reopen its need and
    any offer that gets capacity back. Returns the removed matches."""
    proposed = [m for m in store.list_matches(event_id) if m.status == "proposed"]
    for m in proposed:
        store.remove_match(m.id)
        store.get_need(m.need_id).status = "open"
    for o in store.list_offers(event_id, "exhausted"):
        if store.remaining_capacity(o.id) > 0:
            o.status = "open"
    return proposed


def run(event_id: str, mode: str = "optimal") -> List[Match]:
    """Plan, then commit: store Matches, update statuses, refresh weak-fit reviews.

    Optimal mode re-plans every proposed match, not just the new arrivals, so a need that
    arrives later can take an offer from a weaker proposed match (the accessible van goes
    to the wheelchair user even if a car user posted first). Claimed matches never move.
    A pair that survives keeps its match id. Returns only matches that are new this run.
    """
    with store.lock:
        previous = {}
        if mode == "optimal":
            previous = {(m.need_id, m.offer_id): m for m in _release_proposed(event_id)}
        created = []
        for p in PLANNERS[mode](event_id):
            left_after = store.remaining_capacity(p.offer.id) - p.need.household_size
            kept = previous.get((p.need.id, p.offer.id))
            match = Match(
                id=kept.id if kept else f"m_{uuid.uuid4().hex[:10]}",
                need_id=p.need.id, offer_id=p.offer.id,
                units=p.need.household_size, score=round(p.score, 3),
                reason=reason(p.need, p.offer, left_after), mode=mode,
                **({"created_at": kept.created_at} if kept else {}),
            )
            store.add_match(match)
            if not kept:
                created.append(match)
            p.need.status = "matched"
            if left_after <= 0:
                p.offer.status = "exhausted"
        if mode == "optimal":
            flag_weak_fits(event_id)
        return created


def flag_weak_fits(event_id: str) -> List[ReviewItem]:
    """Open needs with no feasible offer, or whose best offer scores < 25% of the top pair."""
    store.clear_reviews(event_id, "weak_fit")
    pairs = candidate_pairs(event_id)
    top = max((p.score for p in pairs), default=0.0)
    best: Dict[str, float] = {}
    for p in pairs:
        best[p.need.id] = max(best.get(p.need.id, 0.0), p.score)
    flagged = []
    for need in store.list_needs(event_id, "open"):
        if need.id not in best:
            note = "No helper yet: " + nearest_blocker(need)
        elif best[need.id] < WEAK_FIT_RATIO * top:
            note = "Only distant or weak offers so far; more local help is needed."
        else:
            continue
        flagged.append(store.add_review(ReviewItem(
            id=f"rev_weak_{need.id}", need_id=need.id, reason="weak_fit", note=note)))
    return flagged


# Plain wording for the rule a blocked need runs into, most specific first. The keys are the
# start of the strings rules.violation() returns.
_BLOCKERS = [
    ("not enough capacity", "no offer of this kind has room for a household of {size}."),
    ("need requires an accessible vehicle", "no offer of this kind is wheelchair accessible."),
    ("offer is inside the fire zone", "the only offers of this kind are inside the fire area."),
    ("the helper declined", "the helpers offering this have declined."),
    ("offer is exhausted", "every offer of this kind is already in use."),
]


def nearest_blocker(need: Need) -> str:
    """Why no offer of the right kind can take this need, in plain words."""
    same_type = [o for o in store.list_offers(need.event_id)
                 if need.aid_type in o.aid_types and o.status != "withdrawn"]
    if not same_type:
        return f"nobody has offered {aid_label(need.aid_type)}."
    found = [rules.violation(need, o) or "" for o in same_type]
    for start, text in _BLOCKERS:
        if any(v.startswith(start) for v in found):
            return text.format(size=need.household_size)
    return "the offers of this kind are taken by other matches."


def compare(event_id: str) -> Dict[str, dict]:
    """Replay both modes from scratch: proposed (unclaimed) matches are set aside so both
    modes see the same needs and offers, then everything is put back. Nothing is stored.

    Needed because new needs and offers are matched as they arrive, so comparing only the
    leftovers would almost always show zero for both modes.
    """
    with store.lock:  # other requests must not see the temporary state
        need_status = {n.id: n.status for n in store.list_needs(event_id)}
        offer_status = {o.id: o.status for o in store.list_offers(event_id)}
        proposed = _release_proposed(event_id)
        try:
            return _compare_open(event_id)
        finally:
            for m in proposed:
                store.add_match(m)
            for n in store.list_needs(event_id):
                n.status = need_status[n.id]
            for o in store.list_offers(event_id):
                o.status = offer_status[o.id]


def _compare_open(event_id: str) -> Dict[str, dict]:
    open_needs = store.list_needs(event_id, "open")
    health_total = sum(is_health(n) for n in open_needs)
    high_total = sum(geo.access_barrier(n.community, event_id) >= HIGH_BARRIER for n in open_needs)
    out = {}
    for mode, planner in PLANNERS.items():
        chosen = planner(event_id)
        out[mode] = {
            "needs_served": len(chosen),
            "needs_open": len(open_needs),
            "health_served": sum(is_health(p.need) for p in chosen),
            "health_open": health_total,
            "high_barrier_served": sum(
                geo.access_barrier(p.need.community, event_id) >= HIGH_BARRIER for p in chosen),
            "high_barrier_open": high_total,
            "total_score": round(sum(p.score for p in chosen), 3),
        }
    return out
