"""Build-time tool: simplify the Europe GeoJSON for the quiz.

Why adaptive tolerance: a single distance tolerance destroys micro-states
(Monaco, San Marino changed >7% area at 0.005deg), while big countries
(Norway 8,396 vertices) need aggressive simplification. So tolerance scales
with each country's bbox diagonal, clamped to [0.0002, 0.02] degrees.

Usage:
    pip install shapely
    python tools/simplify-europe.py

Reads  data/map.geojson
Writes data/map-simple.geojson  (same features/properties/order)
Prints a per-country area-change report so the effect is auditable.
"""

import json
import math
import os
import sys

from shapely.geometry import mapping, shape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "map.geojson")
DST = os.path.join(ROOT, "data", "map-simple.geojson")


def tolerance_for(geom):
    minx, miny, maxx, maxy = geom.bounds
    diagonal = math.hypot(maxx - minx, maxy - miny)
    return min(0.02, max(0.0002, diagonal * 0.002))


def round_geojson_coords(coords, ndigits=6):
    if isinstance(coords[0], (int, float)):
        return [round(float(v), ndigits) for v in coords]
    return [round_geojson_coords(part, ndigits) for part in coords]


def vertex_count(geom):
    parts = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    return sum(
        len(list(p.exterior.coords)) + sum(len(list(r.coords)) for r in p.interiors)
        for p in parts
    )


def main():
    with open(SRC, encoding="utf-8") as fh:
        data = json.load(fh)

    out_features = []
    total_before = total_after = 0
    worst = (0.0, None)

    for feature in data["features"]:
        geom = shape(feature["geometry"])
        simplified = geom.simplify(tolerance_for(geom), preserve_topology=True)
        if simplified.is_empty or not simplified.is_valid:
            simplified = geom  # never lose a country
        geometry = mapping(simplified)
        geometry["coordinates"] = round_geojson_coords(geometry["coordinates"])

        before, after = vertex_count(geom), vertex_count(simplified)
        total_before += before
        total_after += after
        change = abs(simplified.area - geom.area) / geom.area * 100 if geom.area else 0
        iso2 = feature["properties"].get("ISO2")
        if change > worst[0]:
            worst = (change, iso2)
        print(f"{iso2}: {before:5d} -> {after:5d} vertices, area change {change:.3f}%")

        out_features.append(
            {
                "type": "Feature",
                "properties": feature["properties"],
                "geometry": geometry,
            }
        )

    os.makedirs(os.path.dirname(DST), exist_ok=True)
    with open(DST, "w", encoding="utf-8") as fh:
        json.dump({"type": "FeatureCollection", "features": out_features}, fh, separators=(",", ":"))

    size_kb = os.path.getsize(DST) / 1024
    print(
        f"\nfeatures: {len(data['features'])} -> {len(out_features)}"
        f"\nvertices: {total_before} -> {total_after} ({total_after / total_before * 100:.1f}%)"
        f"\nworst area change: {worst[1]} {worst[0]:.3f}%"
        f"\noutput: {DST} ({size_kb:.0f} KB)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
