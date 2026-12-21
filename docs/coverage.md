# Track coverage (OSM 2026-12-19, timetable 2026-08-30)

Every distinct station-to-station section in the timetable (31,146) was routed on real track, honouring switch geometry
and preferring the left-hand track on double lines (`tools/route_all.mjs`, report by `tools/coverage.mjs`).

Station positions come from OSM where its station code agrees (7,901 of 8,550; `tools/fix_stations.py`).
Small gaps in the mapped track (under 30 m) are bridged. Sections are routed with strict switch rules first, then wider
turns, then reversals; the last resort is a straight line, flagged so the app can mark it as approximate.

| Trains | Count | Share |
|---|---|---|
| Every section on real track, length within 10% (or 3 km) of the timetable | 8,250 | 79.4% |
| Every section on real track, some lengths disagree or need a reversal | 2,044 | 19.7% |
| At least one straight-line section | 95 | 0.9% |

Sections (31,146): 30,424 good, 260 too long, 301 too short, 71 with reversals, 22 station far from track, 68 straight lines.

"Too long" and "too short" may be timetable distances (often charging distances) rather than wrong routes.

Worst offenders by trains affected (station codes): SDAH>BNXR (too short, ~187 trains), PQS>SDAH (no legal route, ~126),
CNS>HGY (no legal route, ~71), AII>KSG (too long, ~64), JSME>JAJ and DGR>ASN (station far from track, ~50 each).
34 stations are over 900 m from track.

Rebuild: `build_timetable.py`, `extract_rail.py`, `route_all.mjs`, `coverage.mjs`, in that order.
