"""Fetch railway-only OSM data in 2-degree squares from Overpass, then write the same files as extract_rail.py.
Usage: fetch_rail.py timetable.sqlite cacheDir outDir      Resumable: finished squares are kept in cacheDir."""
import sys, json, os, time, gzip, math, sqlite3, urllib.request, urllib.parse, urllib.error
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
db, cache, out = sys.argv[1:4]; os.makedirs(cache, exist_ok=True); os.makedirs(out, exist_ok=True)
URL = 'https://overpass-api.de/api/interpreter'; STEP = 2
KEEP = ('railway','usage','service','gauge','bridge','tunnel','layer','electrified','maxspeed','name','ref','passenger_lines',
        'railway:preferred_direction','oneway','construction','bridge:name','voltage','railway:track_ref')
cells = Counter()
for la, lo in sqlite3.connect(db).execute('select lat,lon from stations'):
    for a in (la-.25, la+.25):
        for b in (lo-.25, lo+.25): cells[(math.floor(a/STEP)*STEP, math.floor(b/STEP)*STEP)] += 1
cells = [c for c, _ in cells.most_common()]; t0 = time.time()
def fetch(c):
    f = f'{cache}/{c[0]}_{c[1]}.json.gz'
    if os.path.exists(f): return True
    bb = f'({c[0]},{c[1]},{c[0]+STEP},{c[1]+STEP})'
    q = f'[out:json][timeout:170];(way["railway"~"^(rail|narrow_gauge|light_rail|platform|construction)$"]{bb};node["railway"~"^(station|halt)$"]{bb};);out body geom qt;'
    for k in range(7):
        try:
            r = urllib.request.Request(URL, urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'lohpath-dataset/0.1', 'Accept-Encoding': 'gzip'})
            with urllib.request.urlopen(r, timeout=400) as h: raw = h.read()
            if raw[:2] != b'\x1f\x8b': raw = gzip.compress(raw)
            d = json.loads(gzip.decompress(raw))
            if d.get('remark'): raise ValueError(d['remark'][:120])   # server-side timeout: partial data
            with open(f+'.tmp', 'wb') as h: h.write(raw)
            os.replace(f+'.tmp', f); print(f'{c} {len(raw)//1024} KB, {len(d["elements"])} items, {time.time()-t0:.0f}s', flush=True); return True
        except Exception as e:
            print(f'{c} attempt {k+1}: {type(e).__name__} {str(e)[:120]}', flush=True); time.sleep(min(15*2**k, 180))
    return False
print(len(cells), 'squares', flush=True)
with ThreadPoolExecutor(2) as ex: ok = list(ex.map(fetch, cells))   # 2 at once: the public server's normal allowance
if not all(ok): sys.exit(f'{ok.count(False)} squares failed; run again to retry them')
idx, xy, seen, files = {}, [], set(), {k: open(f'{out}/{k}.jsonl', 'w', encoding='utf8') for k in ('ways', 'platforms', 'osm_stations')}; n = Counter()
for c in cells:
    for e in json.loads(gzip.open(f'{cache}/{c[0]}_{c[1]}.json.gz').read())['elements']:
        k = (e['type'], e['id'])
        if k in seen: continue
        seen.add(k); t = e.get('tags', {})
        if e['type'] == 'node':
            rec = dict(id=e['id'], kind=t['railway'], lat=e['lat'], lon=e['lon'], name=t.get('name'), en=t.get('name:en'), hi=t.get('name:hi'), ref=t.get('ref') or t.get('railway:ref'), station=t.get('station')); w = 'osm_stations'
        else:
            ids = []
            for i, g in zip(e['nodes'], e['geometry']):
                if i not in idx: idx[i] = len(xy); xy.append((round(g['lon']*1e7), round(g['lat']*1e7)))
                ids.append(idx[i])
            rec = dict(id=e['id'], n=ids, t={a: t[a] for a in KEEP if a in t}); w = 'platforms' if t['railway'] == 'platform' else 'ways'
        n[w] += 1; files[w].write(json.dumps(rec, ensure_ascii=False)+'\n')
for f in files.values(): f.close()
import array; a = array.array('i'); [a.extend(p) for p in xy]; open(f'{out}/nodes.bin', 'wb').write(a.tobytes())
print('done', dict(n), len(xy), 'points', f'{time.time()-t0:.0f}s')
