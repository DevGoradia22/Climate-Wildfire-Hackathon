"""Simplify the 153 MB sk_2025_north perimeter GeoJSON to < 2 MB. OWNER: Person A.

Run from repo root: python scripts/simplify_perimeters.py
Outputs backend/static/perimeter_sk_2025_north.min.geojson (kept out of data/ LFS).
"""

import time
from pathlib import Path
from typing import Any, List

import shapely
from shapely import make_valid, unary_union

_ROOT = Path(__file__).resolve().parent.parent
_INPUT = _ROOT / "data" / "perimeters_sk_2025_north.geojson"
_OUTPUT = _ROOT / "backend" / "static" / "perimeter_sk_2025_north.min.geojson"
_MAX_BYTES = 2 * 1024 * 1024


def main() -> None:
    if not _INPUT.exists():
        raise FileNotFoundError(f"Missing input GeoJSON: {_INPUT}")

    t0 = time.time()
    print(f"Loading {_INPUT.name} via shapely.from_geojson...", flush=True)
    collection = shapely.from_geojson(_INPUT.read_bytes())
    raw_geoms = list(collection.geoms) if hasattr(collection, "geoms") else [collection]
    print(f"Loaded {len(raw_geoms)} features in {time.time() - t0:.2f}s", flush=True)

    # Fast C-level pre-simplification (~220m) before repair & union so millions of
    # Sentinel-2 raster-trace vertices don't stall GEOS unary_union.
    t1 = time.time()
    pre = shapely.simplify(raw_geoms, tolerance=0.002, preserve_topology=False)
    geoms: List[Any] = []
    for geom in pre:
        if geom.is_empty:
            continue
        if not geom.is_valid:
            geom = make_valid(geom)
        if not geom.is_empty:
            geoms.append(geom)

    merged = unary_union(geoms)
    print(f"Pre-simplified & unioned in {time.time() - t1:.2f}s", flush=True)

    _OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    chosen_bytes = b""
    chosen_tol = None

    for tol in (0.003, 0.005, 0.01, 0.02, 0.05):
        simplified = merged.simplify(tol, preserve_topology=True)
        snapped = shapely.set_precision(simplified, grid_size=0.0001)
        geom_geojson = shapely.to_geojson(snapped)
        payload = (
            '{"type":"FeatureCollection","features":[{"type":"Feature",'
            f'"properties":{{"event_id":"sk_2025_north","tolerance_deg":{tol}}},'
            f'"geometry":{geom_geojson}'
            "}]}"
        )
        encoded = payload.encode("utf-8")
        print(f"  tol={tol}: {len(encoded) / 1024:.1f} KB", flush=True)
        chosen_bytes = encoded
        chosen_tol = tol
        if len(encoded) < _MAX_BYTES:
            break

    _OUTPUT.write_bytes(chosen_bytes)
    print(
        f"Wrote {_OUTPUT.relative_to(_ROOT)} "
        f"({len(chosen_bytes) / 1024:.1f} KB, tol={chosen_tol})",
        flush=True,
    )


if __name__ == "__main__":
    main()
