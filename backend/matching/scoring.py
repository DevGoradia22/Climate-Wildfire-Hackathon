"""B4: how much a need-offer pair is worth. Higher is better. OWNER: Person B."""

from backend import geo
from backend.models import HEALTH_AID_TYPES, Need, Offer

# All tuning knobs in one place.
WEIGHTS = {
    "urgency": {"immediate": 3.0, "short_term": 2.0, "ongoing_recovery": 1.0},
    "health_mult": 2.0,
    "no_vehicle": 0.2,
    "medication": 0.2,
    "fit": {"same": 1.0, "near": 0.7, "far": 0.4},
}

HIGH_BARRIER = 0.6


def is_health(need: Need) -> bool:
    # no_vehicle is an access barrier, not a health need, so it does not count here.
    return need.aid_type in HEALTH_AID_TYPES or any(f != "no_vehicle" for f in need.health_flags)


def breakdown(need: Need) -> dict:
    """The parts of priority(), so people can see why a need is ranked where it is.
    hard_to_reach is the community's access barrier: remoteness from host towns plus
    closeness to the fire (computed by Person A's geo.access_barrier)."""
    parts = {
        "urgency": WEIGHTS["urgency"][need.urgency],
        "health": WEIGHTS["health_mult"] if is_health(need) else 1.0,
        "hard_to_reach": round(geo.access_barrier(need.community, need.event_id), 3),
        "no_vehicle": WEIGHTS["no_vehicle"] * ("no_vehicle" in need.health_flags),
        "medication": WEIGHTS["medication"] * ("medication" in need.health_flags),
    }
    parts["priority"] = round(parts["urgency"] * parts["health"] * (
        1 + parts["hard_to_reach"] + parts["no_vehicle"] + parts["medication"]), 3)
    return parts


def priority(need: Need) -> float:
    """How much serving this need matters, before looking at any offer."""
    return breakdown(need)["priority"]


def fit(need: Need, offer: Offer) -> float:
    return WEIGHTS["fit"][geo.community_tier(need.community, offer.community, need.event_id)]


def score(need: Need, offer: Offer) -> float:
    return priority(need) * fit(need, offer)
