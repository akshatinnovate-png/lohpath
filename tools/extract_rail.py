"""OSM PBF -> compact rail graph input. Usage: extract_rail.py india.osm.pbf outdir
Writes nodes.bin (int32 lon,lat *1e7), ways.jsonl (node indexes + tags), osm_stations.jsonl."""
import sys, json, os, time
import numpy as np, osmium
from osmium.osm import NODE, WAY
src, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True); t0 = time.time()
TRACK = {'rail', 'narrow_gauge', 'light_rail', 'subway', 'monorail', 'construction'}
KEEP = ('railway','usage','service','gauge','bridge','tunnel','layer','electrified','maxspeed','name','ref','passenger_lines',
        'railway:preferred_direction','oneway','construction','bridge:name','voltage','railway:track_ref')
ways, plats, refs, stations = [], [], set(), []
fp = osmium.FileProcessor(src, NODE | WAY).with_filter(osmium.filter.KeyFilter('railway'))
for o in fp:
    t = o.tags
    if o.is_node():
        if t.get('railway') in ('station','halt','stop','signal','level_crossing'):
            k = t['railway']
            if k in ('station','halt'):
                stations.append(dict(id=o.id, kind=k, lat=o.lat, lon=o.lon, name=t.get('name'), en=t.get('name:en'), hi=t.get('name:hi'), ref=t.get('ref') or t.get('railway:ref'), station=t.get('station')))
        continue
    k = t.get('railway')
    if k in TRACK or k == 'platform':
        n = [x.ref for x in o.nodes]
        if len(n) < 2: continue
        refs.update(n); rec = dict(id=o.id, n=n, t={a: t[a] for a in KEEP if a in t})
        (plats if k == 'platform' else ways).append(rec)
print(f'pass 1: {len(ways)} track ways, {len(plats)} platforms, {len(stations)} station nodes, {len(refs)} nodes, {time.time()-t0:.0f}s', flush=True)
ids = np.fromiter(refs, np.int64, len(refs)); ids.sort()
xy = np.full((len(ids), 2), 2**31-1, np.int32)
fp = osmium.FileProcessor(src, NODE).with_filter(osmium.filter.IdFilter(ids.tolist()))
for o in fp:
    i = np.searchsorted(ids, o.id)
    if ids[i] == o.id: xy[i] = (o.location.x, o.location.y)
miss = int((xy[:, 0] == 2**31-1).sum())
xy.tofile(f'{out}/nodes.bin')
for name, L in (('ways', ways), ('platforms', plats)):
    with open(f'{out}/{name}.jsonl', 'w', encoding='utf8') as f:
        for w in L:
            w['n'] = np.searchsorted(ids, w['n']).tolist(); f.write(json.dumps(w, ensure_ascii=False)+'\n')
with open(f'{out}/osm_stations.jsonl', 'w', encoding='utf8') as f:
    for s in stations: f.write(json.dumps(s, ensure_ascii=False)+'\n')
print(f'done: {miss} nodes without a position, {time.time()-t0:.0f}s')
