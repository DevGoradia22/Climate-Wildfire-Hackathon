"""Geography helpers. OWNER: Person A. Person B calls these; the signatures are frozen.

Loads data/communities.csv and data/community_fire_distance.csv once at import.
Uses distance_band only (never km_to_burn) and returns None for unknown/perimeterless
fire-zone checks such as bc_2026_summerland.
"""

import csv
import math
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from backend.models import CommunityInfo, DistanceBand, Tier

_DATA_DIR = Path(__file__).resolve().parent.parent / "data"

_EXPOSURE_WEIGHTS: Dict[str, float] = {
    "inside_or_adjacent": 1.0,
    "0-25km": 0.75,
    "25-100km": 0.4,
    "100-200km": 0.2,
    "unknown": 0.5,
}

_VALID_BANDS = set(_EXPOSURE_WEIGHTS.keys())


def _load_geo_data() -> Tuple[
    Dict[Tuple[str, str], CommunityInfo],
    Dict[Tuple[str, str], CommunityInfo],
    Dict[str, List[CommunityInfo]],
    Dict[str, List[CommunityInfo]],
]:
    distances: Dict[Tuple[str, str], Dict[str, str]] = {}
    with (_DATA_DIR / "community_fire_distance.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            distances[(row["event_id"], row["community"])] = row

    by_key: Dict[Tuple[str, str], CommunityInfo] = {}
    by_lower: Dict[Tuple[str, str], CommunityInfo] = {}
    by_event: Dict[str, List[CommunityInfo]] = {}
    hosts_by_event: Dict[str, List[CommunityInfo]] = {}

    with (_DATA_DIR / "communities.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            event_id = row["event_id"]
            name = row["community"]
            dist_row = distances.get((event_id, name))

            raw_band = dist_row["distance_band"] if dist_row else "unknown"
            band: DistanceBand = raw_band if raw_band in _VALID_BANDS else "unknown"  # type: ignore[assignment]
            point_type = (
                dist_row["point_type"]
                if dist_row and dist_row.get("point_type")
                else row.get("feature_type", "")
            )

            info = CommunityInfo(
                name=name,
                event_id=event_id,
                province=row["province"],
                role=row["role"],  # type: ignore[arg-type]
                lat=float(row["lat"]),
                lon=float(row["lon"]),
                distance_band=band,
                point_type=point_type,
            )
            by_key[(event_id, name)] = info
            by_lower[(event_id, name.strip().lower())] = info
            by_event.setdefault(event_id, []).append(info)
            if info.role == "host":
                hosts_by_event.setdefault(event_id, []).append(info)

    return by_key, by_lower, by_event, hosts_by_event


_COMMUNITIES, _COMMUNITIES_LOWER, _EVENT_COMMUNITIES, _EVENT_HOSTS = _load_geo_data()


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * radius_km * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def event_communities(event_id: str) -> List[CommunityInfo]:
    """All gazetteer communities for an event."""
    return list(_EVENT_COMMUNITIES.get(event_id, []))


def community_info(name: str, event_id: str) -> Optional[CommunityInfo]:
    """Row for this community in this event, or None if it is not listed."""
    info = _COMMUNITIES.get((event_id, name))
    if info is not None:
        return info
    return _COMMUNITIES_LOWER.get((event_id, name.strip().lower()))


def community_tier(a: str, b: str, event_id: str) -> Tier:
    """same = same community, near = under 100 km apart, far = otherwise."""
    info_a = community_info(a, event_id)
    info_b = community_info(b, event_id)
    if a == b or (info_a is not None and info_b is not None and info_a.name == info_b.name):
        return "same"
    if info_a is None or info_b is None:
        return "far"
    dist_km = _haversine_km(info_a.lat, info_a.lon, info_b.lat, info_b.lon)
    return "near" if dist_km < 100.0 else "far"


def in_fire_zone(name: str, event_id: str) -> Optional[bool]:
    """True if the distance band is inside_or_adjacent. None when unknown
    (for example bc_2026_summerland, which has no perimeter)."""
    if event_id == "bc_2026_summerland":
        return None
    info = community_info(name, event_id)
    if info is None or info.distance_band == "unknown":
        return None
    return info.distance_band == "inside_or_adjacent"


def access_barrier(name: str, event_id: str) -> float:
    """Community-level barrier score from 0 (easy to reach help) to 1 (hard)."""
    info = community_info(name, event_id)
    if info is None:
        return 0.5
    exposure = _EXPOSURE_WEIGHTS.get(info.distance_band, 0.5)
    if info.role == "host":
        remoteness = 0.0
    else:
        hosts = _EVENT_HOSTS.get(event_id, [])
        if not hosts:
            remoteness = 1.0
        else:
            min_km = min(_haversine_km(info.lat, info.lon, h.lat, h.lon) for h in hosts)
            remoteness = min(min_km / 400.0, 1.0)
    return 0.5 * exposure + 0.5 * remoteness
