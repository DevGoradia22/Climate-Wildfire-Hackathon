"""Real-data aggregate insights. OWNER: Person A.

Reads data/wildfire_mutual_aid_wcan_2021_2026.csv once at import and exposes
aggregate-only counts and coverage metrics. Never emits row-level records,
identifiers, or raw paraphrase text.
"""

from collections import Counter
import csv
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend import geo

_DATA_DIR = Path(__file__).resolve().parent.parent / "data"

_COVERAGE_CAVEAT = (
    "Facebook and TikTok are not in the dataset; low counts may reflect where "
    "people posted, not lower need."
)


def _load_aggregate_rows() -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    csv_path = _DATA_DIR / "wildfire_mutual_aid_wcan_2021_2026.csv"
    with csv_path.open("r", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            aid_types = [
                part.strip()
                for part in (row.get("aid_types") or "").split("|")
                if part.strip()
            ]
            rows.append(
                {
                    "event_id": (row.get("event_id") or "").strip(),
                    "direction": (row.get("direction") or "").strip(),
                    "aid_types": aid_types,
                    "urgency": (row.get("urgency") or "").strip(),
                    "date_week": (row.get("date_week") or "").strip(),
                }
            )
    return rows


_ROWS: List[Dict[str, Any]] = _load_aggregate_rows()


def summary(event_id: Optional[str] = None) -> Dict[str, Any]:
    """Aggregate counts by direction, aid_type, urgency, and date_week."""
    filtered = [r for r in _ROWS if not event_id or r["event_id"] == event_id]

    direction_counts: Counter = Counter()
    aid_type_counts: Counter = Counter()
    urgency_counts: Counter = Counter()
    week_counts: Counter = Counter()

    for r in filtered:
        if r["direction"]:
            direction_counts[r["direction"]] += 1
        for aid in r["aid_types"]:
            aid_type_counts[aid] += 1
        if r["urgency"]:
            urgency_counts[r["urgency"]] += 1
        if r["date_week"]:
            week_counts[r["date_week"]] += 1

    return {
        "event_id": event_id or "all",
        "total_rows": len(filtered),
        "by_direction": dict(direction_counts.most_common()),
        "by_aid_type": dict(aid_type_counts.most_common()),
        "by_urgency": dict(urgency_counts.most_common()),
        "by_date_week": dict(sorted(week_counts.items())),
        "citation": "Wildfire Collective Hackathon mutual-aid dataset, release dated Nov 24, 2026",
    }


def coverage() -> Dict[str, Any]:
    """Per-event CSV row counts vs evacuated community counts from communities.csv."""
    csv_counts = Counter(r["event_id"] for r in _ROWS if r["event_id"])
    all_event_ids = sorted(set(geo._EVENT_COMMUNITIES.keys()) | set(csv_counts.keys()))

    events: List[Dict[str, Any]] = []
    for ev in all_event_ids:
        evac_count = sum(
            1 for c in geo.event_communities(ev) if c.role == "evacuated"
        )
        row_count = csv_counts.get(ev, 0)
        ratio = round(row_count / evac_count, 2) if evac_count > 0 else None
        events.append(
            {
                "event_id": ev,
                "csv_rows": row_count,
                "evacuated_communities": evac_count,
                "rows_per_evacuated_community": ratio,
            }
        )

    return {
        "caveat": _COVERAGE_CAVEAT,
        "events": events,
    }
