# Files for my website hosted using github pages at https://Dragonogs.pages.dev

## Map quiz data

The Europe map page loads `data/map-simple.geojson`, a simplified version of
`data/map.geojson` (280 KB instead of 2.2 MB). Regenerate it with
`python tools/simplify-europe.py` (requires `pip install shapely`).
Coverage checks in `js/map.js` / `js/map-usa.js` use a bbox pre-filter plus
per-country accumulators with 128-step circles, instead of intersecting one
growing global union against every country on each guess.

> ⚠️ **REMINDER:** `http://127.0.0.1:8000/*` and `http://localhost:8000/*` were
> added to the Maps API key's website restrictions for local testing. Remove
> those two entries in Google Cloud Console (Credentials → your key →
> Website restrictions) once local testing is finished.
