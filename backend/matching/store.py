"""In-memory store of Needs, Offers and Matches. OWNER: Person B.
Person A calls need_counts(); its signature is frozen."""

from typing import Dict


def need_counts(event_id: str) -> Dict[str, int]:
    """Number of Needs received per community for this event (all statuses)."""
    return {}  # TODO(B)
