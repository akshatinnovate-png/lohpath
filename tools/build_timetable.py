"""Timetable GTFS -> SQLite. Usage: build_timetable.py gtfs.zip stations.json out.sqlite"""
import sys, zipfile, csv, io, json, sqlite3, re, os, math
from collections import defaultdict, Counter
gz, sj, out = sys.argv[1:4]
z = zipfile.ZipFile(gz)
def rows(n): return csv.DictReader(io.TextIOWrapper(z.open(n), 'utf-8-sig'))
def secs(t):
    if not t.strip(): return None
    h, m, s = map(int, t.split(':')); return h*3600+m*60+s
def km(a, b, c, d):
    p = math.pi/180
    h = math.sin((c-a)*p/2)**2+math.cos(a*p)*math.cos(c*p)*math.sin((d-b)*p/2)**2
    return 12742*math.asin(math.sqrt(h))
# (class, pattern on name) first match wins; number prefixes are fallbacks
PAT = [('vande_bharat', r'VANDE ?BHARAT|\bVB\b|VNDB'), ('namo_bharat', r'NAMO ?BHARAT|VANDE METRO'), ('amrit_bharat', r'AMRIT ?BHARAT|AMRIT B'),
 ('parcel', r'PARCEL|CARGO|\bPCET\b|MILK|\bPRCL'), ('tejas_rajdhani', r'TEJAS RAJ'), ('rajdhani', r'RAJDHANI|\bRAJ\b'), ('tejas', r'TEJAS'), ('gatimaan', r'GATIMAAN'),
 ('jan_shatabdi', r'JAN ?SHATABDI|JANSHATABDI|JAN SHATA'), ('shatabdi', r'SHATABDI|\bSHTBDI\b'), ('duronto', r'DURONTO'), ('humsafar', r'HUMSAFAR|HUMSAFR'),
 ('garib_rath', r'GARIB ?RATH|\bGARIBRATH'), ('antyodaya', r'ANTYODAYA'), ('double_decker', r'DOUBLE ?DECK|\bAC DD\b|UDAY'), ('sampark_kranti', r'SAMP(ARK)? ?K|SAMPRK'),
 ('toy_train', r'TOY|NDM|KALKA.*SHIMLA|NMR|MTP.*UAM|UAM.*MTP'), ('memu', r'MEMU'), ('demu', r'DEMU|DMU|RAILCAR|RAIL ?BUS'), ('emu', r'\bEMU\b|LOCAL|SUBURBAN|FAST|SLOW')]
def classify(no, name):
    for c, p in PAT:
        if re.search(p, name.upper()): return c, 'name'
    if len(no) == 5:
        if no[0] == '3' or no[0] == '4' or no[0] == '9': return 'emu', 'number'
        if no[0] == '6': return 'memu', 'number'
        if no[0] == '7': return 'demu', 'number'
        if no[0] == '5': return 'passenger', 'number'
        if no[0] == '2' or no[:2] in ('12',): return 'superfast', 'number'
    return 'express', 'number'
extra = {s['code']: s for s in json.load(open(sj, encoding='utf8'))}
cal = {r['service_id']: r for r in rows('calendar.txt')}
routes = {r['route_id']: r for r in rows('routes.txt')}
trips = {r['trip_id']: r for r in rows('trips.txt')}
st = defaultdict(list)
for r in rows('stop_times.txt'):
    st[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], secs(r['arrival_time']), secs(r['departure_time']), float(r['shape_dist_traveled'] or 0)))
if os.path.exists(out): os.remove(out)
db = sqlite3.connect(out)
db.executescript('''create table stations(code text primary key,name text,lat real,lon real,state text,zone text,n_trains int,alt_km real);
create table trains(no text primary key,name text,class text,class_src text,src text,dst text,days int,valid_from text,valid_to text,dist_km real,n_stops int,dep int,dur_min int);
create table stops(no text,seq int,code text,arr int,dep int,km real,primary key(no,seq)) without rowid;
create table meta(k text primary key,v text);''')
use = Counter(); cls = Counter(); issues = Counter()
for t, L in st.items():
    L.sort(); tr = trips[t]; ro = routes[tr['route_id']]; c = cal[tr['service_id']]
    no, name = ro['route_short_name'], ro['route_long_name']
    k, ks = classify(no, name); cls[k] += 1
    days = sum(1 << i for i, d in enumerate(['monday','tuesday','wednesday','thursday','friday','saturday','sunday']) if c[d] == '1')
    if not days: issues['no running days'] += 1
    prev = -1
    for i, (q, s, a, d, x) in enumerate(L):
        if a is None or d is None: issues['missing time'] += 1
        else:
            if a < prev or d < a: issues['time goes backwards'] += 1
            prev = d
        use[s] += 1
        db.execute('insert into stops values(?,?,?,?,?,?)', (t, i, s, a, d, x))
    db.execute('insert into trains values(?,?,?,?,?,?,?,?,?,?,?,?,?)', (t, name, k, ks, L[0][1], L[-1][1], days, c['start_date'], c['end_date'], L[-1][4], len(L), L[0][3], (L[-1][2]-L[0][3])//60))
for r in rows('stops.txt'):
    c = r['stop_id']; e = extra.get(c); alt = None; la, lo = float(r['stop_lat']), float(r['stop_lon'])
    if e and (e.get('coordinates') or {}).get('latitude'):
        alt = km(la, lo, e['coordinates']['latitude'], e['coordinates']['longitude'])
    db.execute('insert into stations values(?,?,?,?,?,?,?,?)', (c, re.sub(r'\s+', ' ', r['stop_name']), la, lo, e and e.get('state'), e and e.get('zone'), use[c], alt))
fi = next(rows('feed_info.txt')); db.execute('insert into meta values(?,?)', ('timetable_version', fi['feed_version']))
db.execute('create index stops_code on stops(code)'); db.commit()
q = lambda s: db.execute(s).fetchall()
print('trains', q('select count(*) from trains'), 'stations', q('select count(*) from stations'), 'stops', q('select count(*) from stops'))
print('classes', cls.most_common()); print('issues', dict(issues))
print('class from name/number', q('select class_src,count(*) from trains group by 1'))
print('trains with stop not in stations', q('select count(distinct no) from stops where code not in (select code from stations)'))
print('coords disagree >5km / >50km / no second source', q('select sum(alt_km>5),sum(alt_km>50),sum(alt_km is null) from stations'))
print('outside India box', q('select code,name,lat,lon from stations where lat<6 or lat>36 or lon<68 or lon>98 limit 20'))
print('valid_to', q('select substr(valid_to,1,6),count(*) from trains group by 1 order by 1'))
import datetime
t = '20261220'; print('valid on', t, q(f"select count(*) from trains where valid_from<='{t}' and valid_to>='{t}'"))
for n in ('22691','26401','12951','22435'): print(q(f"select no,name,class,src,dst,days,dist_km,n_stops,valid_from,valid_to from trains where no='{n}'"))
print('sample unclassified names', q("select no,name from trains where class='express' order by random() limit 12"))
