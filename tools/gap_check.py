import sqlite3,sys,re
db=sqlite3.connect(sys.argv[1]); q=lambda s,*a:db.execute(s,a).fetchall()
print('26xxx',q("select no,name,class,src,dst from trains where no like '26%' limit 40"), q("select count(*) from trains where no like '26%'"))
print('27xxx',q("select count(*),min(no),max(no) from trains where no like '27%'"))
print('VB list',[(n) for n, in q("select no from trains where class='vande_bharat' order by no")])
print('at Srinagar/Katra/Reasi/Banihal',q("select s.code,s.name,s.n_trains from stations s where name like '%SRINAGAR%' or name like '%KATRA%' or name like '%REASI%' or name like '%BANIHAL%' or name like '%SANGALDAN%'"))
print('trains touching SINA/SVDK', q("select distinct t.no,t.name,t.class from trains t join stops s on s.no=t.no where s.code in ('SINA','SVDK') limit 40"))
print('number ranges',q("select substr(no,1,1),count(*) from trains group by 1"))
# unpaired: most services run as odd/even pairs
nos={n for n, in q('select no from trains')}
un=[n for n in nos if n.isdigit() and str(int(n)+(1 if int(n)%2 else -1)).zfill(len(n)) not in nos]
print('no return pair',len(un), 'non-special',len([n for n in un if n[0] in '12']), sorted([n for n in un if n[0] in '12'])[:40])
print('worst coord disagreements',q('select code,name,lat,lon,alt_km,n_trains from stations where alt_km>20 order by alt_km desc limit 15'))
print('implied speed >170 between stops:')
r=q('select a.no,a.code,b.code,(b.km-a.km)*3600.0/(b.arr-a.dep) v,b.km-a.km from stops a join stops b on b.no=a.no and b.seq=a.seq+1 where b.arr>a.dep and v>170')
print(len(r),r[:12]); print('same time both stops',q('select count(*) from stops a join stops b on b.no=a.no and b.seq=a.seq+1 where b.arr<=a.dep and b.km>a.km'))
