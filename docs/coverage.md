# Track coverage (OSM 2026-12-19, timetable 2026-08-30)

Every distinct station-to-station section in the timetable (31,146) was routed on real track, honouring switch geometry
and preferring the left-hand track on double lines (`tools/route_all.mjs`, report by `tools/coverage.mjs`).

| Trains | Count | Share |
|---|---|---|
| Every section routed, length within 10% (or 3 km) of the timetable | 5,926 | 57% |
| Complete line, but some lengths disagree or a station is over 900 m from track | 3,384 | 33% |
| At least one section with no route | 1,079 | 10% |

Sections: 28,757 good, 996 too long, 953 too short, 179 station far from track, 197 no legal route, 64 no track near a station.

"Too long" and "too short" may be wrong timetable distances rather than wrong routes. Not yet investigated.

Worst offenders by trains affected (station codes): SDAH>BNXR (too short, ~187 trains), PQS>SDAH (no legal route, ~126),
CNS>HGY (no legal route, ~71), AII>KSG (too long, ~64), JSME>JAJ and DGR>ASN (station far from track, ~50 each).
34 stations are over 900 m from track.

Rebuild: `build_timetable.py`, `extract_rail.py`, `route_all.mjs`, `coverage.mjs`, in that order.
