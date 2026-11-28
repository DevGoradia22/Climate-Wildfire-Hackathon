"""Communities with no phone or internet service, from a telecom outage report. OWNER: Person B.

outage_sample.json is SAMPLE DATA in the shape a provider could share; swap in a real feed later.
"""

import json
from pathlib import Path
from typing import Dict, List

from backend import geo

_DATA = json.loads((Path(__file__).resolve().parent / "outage_sample.json").read_text(encoding="utf-8"))
SOURCE = _DATA["source"]


def outages(event_id: str, need_counts: Dict[str, int]) -> Dict[str, object]:
    """The outage list for this event, with each community's fire band, how hard it is to
    reach, and how many requests reached the board from it (most likely sent before the outage)."""
    rows: List[dict] = []
    for o in _DATA["events"].get(event_id, []):
        info = geo.community_info(o["community"], event_id)
        rows.append({**o,
                     "distance_band": info.distance_band if info else "unknown",
                     "access_barrier": round(geo.access_barrier(o["community"], event_id), 3),
                     "needs_received": need_counts.get(o["community"], 0)})
    return {"event_id": event_id, "source": SOURCE, "communities": rows}
