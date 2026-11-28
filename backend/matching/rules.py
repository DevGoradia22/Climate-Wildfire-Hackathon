"""B3: hard rules. A need-offer pair can be matched only if every rule holds. OWNER: Person B."""

from typing import Optional

from backend import geo
from backend.matching import store
from backend.matching.routing import LOW_CONFIDENCE
from backend.models import ESCALATE_FLAGS, Need, Offer

TRANSPORT_TYPES = {"transportation", "accessible_transport"}


def violation(need: Need, offer: Offer) -> Optional[str]:
    """The first rule this pair breaks, or None if the pair is feasible."""
    if need.event_id != offer.event_id:
        return "different event"
    # Repeats B2 on purpose: an escalated need must never be matched, whatever its status says.
    if ESCALATE_FLAGS.intersection(need.health_flags):
        return "clinical need, route to formal services"
    if need.status != "open":
        return f"need is {need.status}"
    if offer.status != "open":
        return f"offer is {offer.status}"
    if offer.parse_confidence < LOW_CONFIDENCE:
        return "offer parse needs review"
    if need.aid_type not in offer.aid_types:
        return f"offer does not include {need.aid_type}"
    if store.remaining_capacity(offer.id) < need.household_size:
        return f"not enough capacity for household of {need.household_size}"
    if geo.in_fire_zone(offer.community, offer.event_id) is True:
        return "offer is inside the fire zone"
    needs_access = need.needs_accessible or "mobility" in need.health_flags
    if need.aid_type in TRANSPORT_TYPES and (needs_access or need.aid_type == "accessible_transport"):
        if not offer.accessible:
            return "need requires an accessible vehicle"
    return None


def feasible(need: Need, offer: Offer) -> bool:
    return violation(need, offer) is None
