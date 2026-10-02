"""Apply a completed image audit without changing case assignments or game stats."""
from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import sys

SITE = Path(__file__).resolve().parents[1]
CURATOR = Path('/Users/dmitriy/Downloads/sticker_curator')
sys.path.insert(0,str(CURATOR))
from sticker_curator import _make_review_html

def read(path):
    return json.loads(path.read_text())
def write(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False))

audit = read(CURATOR / 'image_health/audit.json')
catalog = read(SITE / 'public/catalog.json')
collections = read(SITE / 'public/collections.json')
retired = read(SITE / 'public/retired-catalog.json')
report = read(SITE / 'public/curation-report.json')
assert set(audit) == {s['id'] for s in catalog}, 'Incomplete/stale audit'
assert all(a['status'] in {'ok','recovered','unresolved'} for a in audit.values())
backup = CURATOR / 'backups' / datetime.now().strftime('image-health-%Y%m%d-%H%M%S-%f')
backup.mkdir(parents=True)
for root,prefix,names in [(SITE,'site',['public/catalog.json','public/collections.json','public/retired-catalog.json','public/curation-report.json']),
                          (CURATOR,'curator',['catalog.categorized.json','catalog.cleaned.json','catalog.rejected.final.json','catalog.rejected.json','review/index.json','review/index.html'])]:
    for name in names:
        source=root/name
        if source.exists():
            destination=backup/prefix/name
            destination.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(source,destination)

accepted,excluded,urls=[],[],{}
for sticker in catalog:
    check=audit[sticker['id']]
    assert check['url'] == sticker['url']
    if check['status']=='unresolved':
        excluded.append({**sticker,'reviewDecision':'BROKEN','retired':True,'collectionId':'','collectionName':'Архив · битое изображение'})
        continue
    if check['status']=='recovered':
        path=SITE/'public'/check['newUrl'].lstrip('/')
        assert path.is_file() and path.stat().st_size>0
        urls[sticker['url']]=check['newUrl']
        sticker={**sticker,'imageSourceUrl':sticker.get('imageSourceUrl',sticker['url']),'url':check['newUrl']}
    accepted.append(sticker)
assert len({s['url'] for s in accepted}) == len(accepted)
by_id={s['id']:s for s in accepted}
weights={'common':70,'rare':20,'epic':8,'legendary':1.8,'mythic':.2}
for collection in collections:
    pool=[s for s in accepted if s['collectionId']==collection['id']]
    collection['count']=len(pool)
    collection['cover']=urls.get(collection['cover'],collection['cover'])
    collection['preview']=[next(s for s in pool if s['rarity']==rarity) for rarity in weights if any(s['rarity']==rarity for s in pool)]
    collection['rarityCounts']={r:sum(s['rarity']==r for s in pool) for r in weights}
    total=sum(weights[r] for r,n in collection['rarityCounts'].items() if n)
    collection['odds']={r:round(weights[r]/total*100,4) for r,n in collection['rarityCounts'].items() if n}
    if pool and collection['cover'] not in {s['url'] for s in pool}:
        collection['cover']=pool[0]['url']
collections=[c for c in collections if c['count']]
summary={'checked':len(audit),'recovered':sum(x['status']=='recovered' for x in audit.values()),
         'excluded':len(excluded),'completedAt':datetime.now(timezone.utc).isoformat()}
report.update(retained=len(accepted),removed=len(retired)+len(excluded),collections=len(collections),
              families=dict(Counter(s['family'] for s in accepted)),imageAudit=summary)
report.pop('backup',None)
write(SITE/'public/catalog.json',accepted)
write(SITE/'public/collections.json',collections)
write(SITE/'public/retired-catalog.json',retired+excluded)
write(SITE/'public/curation-report.json',report)
write(CURATOR/'catalog.cleaned.json',accepted)
categorized=read(CURATOR/'catalog.categorized.json')
write(CURATOR/'catalog.categorized.json',[{**s,'url':by_id[s['id']]['url'],
      **({'imageSourceUrl':by_id[s['id']]['imageSourceUrl']} if 'imageSourceUrl' in by_id[s['id']] else {})}
      for s in categorized if s['id'] in by_id])
rows=[{**r,'url':by_id[r['id']]['url']} for r in read(CURATOR/'review/index.json') if r['id'] in by_id]
write(CURATOR/'review/index.json',rows)
_make_review_html(rows,CURATOR/'review/index.html',.85)
write(CURATOR/'catalog.rejected.json',retired+excluded)
write(CURATOR/'catalog.rejected.final.json',retired+excluded)
source_summary=read(CURATOR/'category_review/summary.json')
source_summary.update(retained=len(accepted),removed=len(retired)+len(excluded),
                      families=report['families'],imageAudit=summary)
write(CURATOR/'category_review/summary.json',source_summary)
print(json.dumps({**summary,'remaining':len(accepted),'backup':str(backup)}))
