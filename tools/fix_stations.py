"""Move timetable stations onto OSM's positions when OSM agrees: same code within 5 km, or same code and a matching name.
Usage: fix_stations.py timetable.sqlite osm_stations.jsonl"""
import sys, json, sqlite3, math, re, difflib
db = sqlite3.connect(sys.argv[1]); osm = {}
for l in open(sys.argv[2], encoding='utf8'):
    o = json.loads(l)
    for r in re.split(r'[;,/ ]+', o.get('ref') or ''):
        if r: osm.setdefault(r.upper(), []).append(o)
def km(a, b, c, d):
    p = math.pi/180; h = math.sin((c-a)*p/2)**2+math.cos(a*p)*math.cos(c*p)*math.sin((d-b)*p/2)**2; return 12742*math.asin(math.sqrt(h))
norm = lambda s: re.sub(r'\b(JN|JUNCTION|RS|ROAD|HALT|CANTT|CANTONMENT|TERMINUS|CITY|STATION)\b|[^A-Z]', '', (s or '').upper())
cols = [r[1] for r in db.execute('pragma table_info(stations)')]
if 'pos_src' not in cols: db.execute('alter table stations add column pos_src text'); db.execute('alter table stations add column osm_name text')
moved = kept = 0; far = []
for code, name, la, lo in db.execute('select code,name,lat,lon from stations').fetchall():
    best = None
    for o in osm.get(code, []):
        d = km(la, lo, o['lat'], o['lon']); sim = difflib.SequenceMatcher(None, norm(name), norm(o.get('en') or o.get('name'))).ratio()
        if d <= 5 or sim >= .75:
            if not best or d < best[0]: best = (d, o, sim)
    if best:
        db.execute('update stations set lat=?,lon=?,pos_src=?,osm_name=? where code=?', (best[1]['lat'], best[1]['lon'], 'osm', best[1].get('name'), code)); moved += 1
        if best[0] > 5: far.append((code, name, best[1].get('name'), round(best[0], 1)))
    else: db.execute("update stations set pos_src='timetable' where code=?", (code,)); kept += 1
db.commit(); print(f'positions from OSM: {moved}, kept timetable position: {kept}; moved over 5 km by name match: {len(far)}', far[:15])
