"""Unify stats for confirmed visual duplicates; retain IDs, inventory and placements."""
import argparse
from collections import defaultdict
from datetime import datetime
import hashlib
import json
from pathlib import Path
import shutil
import sys

from PIL import Image, ImageDraw, ImageOps

SITE=Path(__file__).resolve().parents[1]
CURATOR=Path('/Users/dmitriy/Downloads/sticker_curator')
OUT=CURATOR/'duplicate_rarity'
FIELDS=('rarity','value','hp','damage','shieldHours','size')
RANK={'common':0,'rare':1,'epic':2,'legendary':3,'mythic':4}
# User's reported pair and additional copies visually confirmed on reported.png.
# Costume, expression and animation variants are intentionally NOT grouped by name.
CONFIRMED=[('7tv:01EZPGMA6G00047EF100A1SBTF','7tv:01FPZ209SG0007YCJT9TVEH0H3',
            '7tv:01FGV4KJGG00064MEQW00DP99Z','7tv:01G7S99W00000AFZYKYR8SSEC5',
            '7tv:01FJ68CNXR000CABD5DKA91DT0'),
           ('7tv:01HBWX7J9800035CEVBE8EX2PR','7tv:01HBWX4Z900003BJ7ERFNM310F')]

def read(path):return json.loads(path.read_text())
def write(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False))
def original(item):
    return SITE/'public'/item['url'].lstrip('/') if item['url'].startswith('/') else CURATOR/'cache/originals'/(item['id'].replace(':','_')+'.webp')

def scan(items):
    parent={s['id']:s['id'] for s in items}
    def root(x):
        while parent[x]!=x:
            parent[x]=parent[parent[x]]
            x=parent[x]
        return x
    def join(a,b):parent[root(b)]=root(a)
    signatures={}
    for number,item in enumerate(items,1):
        path=original(item)
        signature='bytes:'+hashlib.sha256(path.read_bytes()).hexdigest()
        if signature in signatures:join(item['id'],signatures[signature])
        else:signatures[signature]=item['id']
        with Image.open(path) as image:
            if getattr(image,'n_frames',1)==1:
                frame=image.convert('RGBA')
                bbox=frame.getchannel('A').getbbox()
                if bbox:frame=frame.crop(bbox)
                # Ignore invisible RGB garbage, but do not merge recolors or similar poses.
                background=Image.new('RGBA',frame.size,(0,0,0,0))
                background.alpha_composite(frame)
                signature='pixels:'+str(background.size)+':'+hashlib.sha256(background.tobytes()).hexdigest()
                if signature in signatures:join(item['id'],signatures[signature])
                else:signatures[signature]=item['id']
        if number%3000==0:print(f'Image identity scan {number}/{len(items)}',flush=True)
    for group in CONFIRMED:
        assert all(x in parent for x in group)
        for member in group[1:]:join(group[0],member)
    groups=defaultdict(list)
    for item in items:groups[root(item['id'])].append(item)
    return [group for group in groups.values() if len(group)>1 and len({s['rarity'] for s in group})>1]

def contact(items):
    sample=[s for s in items if s['name'] in {'TrollTime','TrollDespair'}]
    canvas=Image.new('RGB',(4*240,((len(sample)+3)//4)*260),'#ededed')
    draw=ImageDraw.Draw(canvas)
    for number,item in enumerate(sample):
        with Image.open(original(item)) as image:frame=image.convert('RGBA')
        frame=ImageOps.contain(frame,(218,208))
        x,y=number%4*240,number//4*260
        canvas.paste(frame,(x,y),frame)
        draw.text((x+2,y+211),item['name']+' '+item['rarity'],fill='black')
        draw.text((x+2,y+232),item['id'][4:17],fill='black')
    canvas.save(OUT/'reported.png')

def apply(items,groups):
    by_id={s['id']:s for s in items}
    changes={}
    report=[]
    for group in groups:
        # Never devalue previously acquired duplicates: keep the strongest existing variant.
        canonical=max(group,key=lambda s:(RANK[s['rarity']],s['hp'],s.get('popularity',0),s['id']))
        for item in group:
            changes[item['id']]={field:canonical[field] for field in FIELDS}
            changes[item['id']]['visualIdentity']=canonical['id']
        report.append({'canonicalId':canonical['id'],'rarity':canonical['rarity'],
                       'members':[{'id':s['id'],'name':s['name'],'previousRarity':s['rarity']} for s in group]})
    backup=CURATOR/'backups'/datetime.now().strftime('duplicate-rarity-%Y%m%d-%H%M%S-%f')
    paths=[SITE/'public/catalog.json',SITE/'public/collections.json',SITE/'public/curation-report.json',
           CURATOR/'catalog.categorized.json',CURATOR/'catalog.cleaned.json',CURATOR/'review/index.json',CURATOR/'review/index.html']
    for path in paths:
        if path.exists():
            target=backup/('site' if path.is_relative_to(SITE) else 'curator')/path.relative_to(SITE if path.is_relative_to(SITE) else CURATOR)
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(path,target)
    for path in paths:
        if not path.exists() or path.name not in {'catalog.json','catalog.categorized.json','catalog.cleaned.json','index.json'}:continue
        rows=read(path)
        write(path,[{**s,**changes.get(s['id'],{})} for s in rows])
    updated=read(SITE/'public/catalog.json')
    assert {s['id'] for s in updated}==set(by_id),'Never remove inventory IDs'
    collections=read(SITE/'public/collections.json')
    weights={'common':70,'rare':20,'epic':8,'legendary':1.8,'mythic':.2}
    for collection in collections:
        pool=[s for s in updated if s['collectionId']==collection['id']]
        collection['preview']=[next(s for s in pool if s['rarity']==r) for r in weights if any(s['rarity']==r for s in pool)]
        collection['rarityCounts']={r:sum(s['rarity']==r for s in pool) for r in weights}
        total=sum(weights[r] for r,n in collection['rarityCounts'].items() if n)
        collection['odds']={r:round(weights[r]/total*100,4) for r,n in collection['rarityCounts'].items() if n}
    write(SITE/'public/collections.json',collections)
    summary={'groups':len(groups),'members':len(changes),'rarityChanged':sum(s['id'] in changes and s['rarity']!=changes[s['id']]['rarity'] for s in items),'canonicalPolicy':'strongest-existing','identification':'exact bytes / exact visible static pixels / user-confirmed pair'}
    curation=read(SITE/'public/curation-report.json')
    curation['visualRarity']=summary
    write(SITE/'public/curation-report.json',curation)
    sys.path.insert(0,str(CURATOR))
    from sticker_curator import _make_review_html
    _make_review_html(read(CURATOR/'review/index.json'),CURATOR/'review/index.html',.85)
    write(OUT/'groups.json',report)
    write(OUT/'summary.json',{**summary,'backup':str(backup)})
    print(json.dumps(summary),flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--apply',action='store_true')
    parser.add_argument('--contact',action='store_true')
    args=parser.parse_args()
    OUT.mkdir(exist_ok=True)
    items=read(SITE/'public/catalog.json')
    if args.contact:contact(items)
    else:
        groups=scan(items)
        write(OUT/'candidates.json',[[s['id'] for s in g] for g in groups])
        if args.apply:apply(items,groups)
        else:print(json.dumps({'groups':len(groups),'members':sum(map(len,groups))}))
