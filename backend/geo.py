"""Geography helpers. OWNER: Person A. Person B calls these; the signatures are frozen.

Until Person A replaces them, the bodies are stubs that return safe placeholder
values so Person B is never blocked.
"""

from typing import Optional

from backend.models import CommunityInfo, Tier


def community_info(name: str, event_id: str) -> Optional[CommunityInfo]:
    """Row for this community in this event, or None if it is not listed."""
    return None  # TODO(A): load data/communities.csv + data/community_fire_distance.csv


def community_tier(a: str, b: str, event_id: str) -> Tier:
    """same = same community, near = under 100 km apart, far = otherwise."""
    return "same" if a == b else "far"  # TODO(A): haversine on community coordinates


def in_fire_zone(name: str, event_id: str) -> Optional[bool]:
    """True if the distance band is inside_or_adjacent. None when unknown
    (for example bc_2026_summerland, which has no perimeter)."""
    return False  # TODO(A)


def access_barrier(name: str, event_id: str) -> float:
    """Community-level barrier score from 0 (easy to reach help) to 1 (hard)."""
    return 0.5  # TODO(A)
