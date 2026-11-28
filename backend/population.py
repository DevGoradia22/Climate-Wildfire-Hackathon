"""Rough population estimates per community, from earlier counts. OWNER: Person B.

The counts in population_sample.json are SAMPLE DATA, not real census figures. The method is
meant to work unchanged once real 2011/2016/2021 census counts are dropped in.
"""

import json
from pathlib import Path
from typing import Dict, List

_FILE = Path(__file__).resolve().parent / "population_sample.json"
_DATA = json.loads(_FILE.read_text(encoding="utf-8"))

SOURCE = _DATA["source"]
RANGE = 0.15  # shown as +/-15%: a trend projection of old counts is rough


def _round(n: float) -> int:
    """Round to a plain-looking figure, so the estimate doesn't look more precise than it is."""
    step = 10 if n < 1000 else 50
    return max(0, int(round(n / step) * step))


def _estimate(name: str, row: dict, year: int) -> dict:
    out = {"community": name, "counts": row.get("counts"), "seasonal": row.get("seasonal", False),
           "estimate": None, "low": None, "high": None, "note": row.get("note")}
    counts = row.get("counts")
    if not counts:
        return out
    years = sorted(int(y) for y in counts)
    last, prev = years[-1], years[-2]
    per_year = (counts[str(last)] - counts[str(prev)]) / (last - prev)
    est = counts[str(last)] + per_year * (year - last)  # carry the latest trend forward
    out.update(estimate=_round(est), low=_round(est * (1 - RANGE)), high=_round(est * (1 + RANGE)))
    if out["seasonal"]:
        out["note"] = "Lake and cabin area: in summer far more people may be there than these counts show."
    return out


def estimates(event_id: str) -> Dict[str, object]:
    """Estimates for every community with sample counts in this event, for the event's year."""
    ev = _DATA["events"].get(event_id)
    if ev is None:
        return {"event_id": event_id, "year": None, "source": SOURCE, "communities": []}
    rows: List[dict] = [_estimate(name, row, ev["year"]) for name, row in ev["communities"].items()]
    return {"event_id": event_id, "year": ev["year"], "source": SOURCE, "range": RANGE, "communities": rows}
