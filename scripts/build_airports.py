"""Gera data/airports.js a partir do OurAirports (airports.csv) e do i18n-iso-countries.

Uso: DATA_DIR=./data/ python3 scripts/build_airports.py
"""
import csv, json, collections, sys
import os
d=os.environ.get('DATA_DIR','./data/')
rows=[]
import re as _re
def shorten(n):
    n=n.replace(' International Airport',' Intl').replace(' Airport','').replace(' Regional',' Rgnl').replace(' Aeropuerto Internacional',' Intl').replace('International','Intl')
    return _re.sub(r'\s+',' ',n).strip()
cont=collections.defaultdict(collections.Counter)
rank={'large_airport':3,'medium_airport':2,'small_airport':1}
for r in csv.DictReader(open(d+'airports.csv',encoding='utf-8')):
    i=r['iata_code'].strip()
    if r['iso_country']: cont[r['iso_country']][r['continent']]+=1
    if len(i)!=3 or not i.isalpha() or r['type'] not in rank: continue
    rk=rank[r['type']]+(1 if r['scheduled_service']=='yes' else 0)
    if rk<2: continue
    rows.append([i.upper(),shorten(r['name']),r['municipality'],r['iso_country'],round(float(r['latitude_deg']),2),round(float(r['longitude_deg']),2),rk])
# dedupe iata by highest rank
best={}
for x in rows:
    if x[0] not in best or x[6]>best[x[0]][6]: best[x[0]]=x
rows=sorted(best.values(),key=lambda x:x[0])
pt=json.load(open(d+'i18n-iso-countries-7.11.0/package/langs/pt.json'))['countries']
codes=json.load(open(d+'i18n-iso-countries-7.11.0/package/codes.json'))
num={c[0]:c[2] for c in codes}
C={}
for iso,c in cont.items():
    n=pt.get(iso); n=n[0] if isinstance(n,list) else n
    C[iso]=[n or iso,num.get(iso,''),c.most_common(1)[0][0]]
if 'XK' in C: C['XK'][1]='XK'  # Kosovo não tem código numérico ISO; world.json usa id 'XK'
out={'cols':['iata','name','city','iso','lat','lon','rank'],'airports':rows,'countries':C}
s=json.dumps(out,ensure_ascii=False,separators=(',',':'))
open('data/airports.js','w').write('window.RECAP_AIRPORTS='+s.replace('<','\\u003c')+';\n')
print(len(rows),len(s))
