"""Apply user-authorized visual policy, exclude known duplicates, preserve account data."""
from collections import Counter
from datetime import datetime
import json,sys,shutil
from pathlib import Path
from PIL import Image,ImageDraw,ImageOps
SITE=Path(__file__).resolve().parents[1]
CURATOR=Path('/Users/dmitriy/Downloads/sticker_curator')
sys.path.insert(0,str(CURATOR))
from sticker_curator import _representative_frame,_make_review_html
def read(path):return json.loads(path.read_text())
def write(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False))
def art_path(s):return SITE/'public'/s['url'].lstrip('/') if s['url'].startswith('/') else CURATOR/'cache/originals'/(s['id'].replace(':','_')+'.webp')
TRUSTED_MEMES={'7tv:01F041BKFG0001TJB3006SVBJ6','7tv:01HCZ4G7X00002P0ZDTYVGYHBY',
               '7tv:01H374GY500000XRQSVQBP6MTQ',
               # Hide-the-Pain-Harold stock meme, visually verified in the spot-check.
               '7tv:01G6X5HEJG0009H0PZMRY82X8M','7tv:01K2CS6GQF0428SNWVA79KY4B9'}

def proposed():
    manifest=read(CURATOR/'classics_filter_v4/manifest.json');rows=[]
    for group in manifest['groups'][1:]:
        path=CURATOR/'classics_filter_v4/results'/f"{group['id']}.json"
        if path.exists():rows.extend({**s,**r} for s,r in zip(group['items'],read(path)['items']))
    ids={s['id'] for s in rows if s['verdict']=='REJECT' and s['confidence']>=.96}
    verifier=CURATOR/'classics_verify_v5/manifest.json'
    if verifier.exists():
        verification=read(verifier);verified=[]
        for group in verification['groups'][1:]:
            path=CURATOR/'classics_verify_v5/results'/f"{group['id']}.json"
            if path.exists():verified.extend({**s,**r} for s,r in zip(group['items'],read(path)['items']))
        ids&={s['id'] for s in verified if s['verdict']=='REJECT' and s['confidence']>=.96}
        ids-=set(verification['protectedIds'])
    ids.update(manifest['reportedRejectIds'])
    # Explicitly approved manual decisions remain authoritative except these new user reports.
    ids-=set(manifest['protectedIds'])-set(manifest['reportedRejectIds'])
    ids-=TRUSTED_MEMES
    return ids,rows

def contact():
    ids,rows=proposed();out=CURATOR/'classics_filter_v4/contact';out.mkdir(exist_ok=True)
    sample=[s for s in rows if s['id'] in ids]
    write(out/'manifest.json',sample)
    # A stratified visual spot-check, not a name-based selection or decision.
    inspected=sample[::max(1,len(sample)//60)][:60]
    for start in range(0,len(inspected),30):
        subset=inspected[start:start+30];canvas=Image.new('RGB',(6*190,5*218),'#ededed');draw=ImageDraw.Draw(canvas)
        for index,s in enumerate(subset):
            with Image.open(art_path(s)) as image:frame,n=_representative_frame(image)
            bbox=frame.getchannel('A').getbbox()
            if bbox:frame=frame.crop(bbox)
            frame=ImageOps.contain(frame,(180,180));x,y=index%6*190,index//6*218;canvas.paste(frame,(x,y),frame)
            draw.text((x,y+183),f'{start+index+1}: {s["name"][:25]}',fill='black')
            draw.text((x,y+200),str(s['confidence']),fill='black')
        canvas.save(out/f'rejects-{start//30+1}.jpg')
    write(out/'spotcheck.json',inspected)
    print(json.dumps({'rejects':len(ids),'checkedCandidates':len(rows),'sampled':len(inspected)}))

def apply():
    manifest=read(CURATOR/'classics_filter_v4/manifest.json')
    assert all((CURATOR/'classics_filter_v4/results'/f"{g['id']}.json").exists() for g in manifest['groups'][1:]),'Complete the targeted review first'
    verification=read(CURATOR/'classics_verify_v5/manifest.json')
    assert all((CURATOR/'classics_verify_v5/results'/f"{g['id']}.json").exists() for g in verification['groups'][1:]),'Complete deletion verification first'
    rejected,rows=proposed()
    catalog=read(SITE/'public/catalog.json');original_count=len(catalog)
    by_id={s['id']:s for s in catalog}
    identities={s.get('visualIdentity',s['id']) for s in catalog if s['id'] in rejected}
    protected=(set(manifest['protectedIds'])-set(manifest['reportedRejectIds']))|TRUSTED_MEMES|set(verification['referenceIds'])
    protected_identities={s.get('visualIdentity',s['id']) for s in catalog if s['id'] in protected}
    identities-=protected_identities
    rejected={s['id'] for s in catalog if s.get('visualIdentity',s['id']) in identities}
    backup=CURATOR/'backups'/datetime.now().strftime('classics-policy-%Y%m%d-%H%M%S-%f')
    paths=[SITE/'public/catalog.json',SITE/'public/collections.json',SITE/'public/retired-catalog.json',SITE/'public/curation-report.json',
           CURATOR/'catalog.categorized.json',CURATOR/'catalog.cleaned.json',CURATOR/'catalog.rejected.final.json',CURATOR/'catalog.rejected.json',
           CURATOR/'review/index.json',CURATOR/'review/index.html',CURATOR/'category_review/summary.json']
    for path in paths:
        if not path.exists():continue
        root=SITE if path.is_relative_to(SITE) else CURATOR
        target=backup/('site' if root==SITE else 'curator')/path.relative_to(root);target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(path,target)
    # Visually confirmed high-resolution copy of the tiny 28px KEKW reference.
    nearest=read(CURATOR/'art_normalization/kekw-nearest.json')
    target=by_id['7tv:01HCZ4G7X00002P0ZDTYVGYHBY'];quality=by_id[nearest[1]['id']]
    ranks={'common':0,'rare':1,'epic':2,'legendary':3,'mythic':4}
    canonical=max([target,quality],key=lambda s:(ranks[s['rarity']],s['hp'],s.get('popularity',0)))
    fields=('rarity','value','hp','damage','shieldHours','size')
    for s in [target,quality]:
        s.update({field:canonical[field] for field in fields});s['visualIdentity']=canonical['id']
    with Image.open(art_path(quality)) as image:frame,n=_representative_frame(image)
    bbox=frame.getchannel('A').getbbox()
    if bbox:frame=frame.crop(bbox)
    assert min(frame.size)>=80,'Do not replace a tiny image with another tiny image'
    assets=SITE/'public/assets/readable';assets.mkdir(exist_ok=True)
    frame.save(assets/(canonical['id'].replace(':','_')+'.webp'),'WEBP',lossless=True)
    canonical.update(readableSourceId=quality['id'],url='/assets/readable/'+canonical['id'].replace(':','_')+'.webp',width=frame.width,height=frame.height)
    active=[];removed=[]
    for s in catalog:
        if s['id'] in rejected:removed.append({**s,'retired':True,'reviewDecision':'REJECT','retirementReason':'Local webcam / random photograph / non-meme screenshot','collectionId':'','collectionName':'Архив · исключён из кейсов'});continue
        if s.get('visualIdentity') and s['visualIdentity']!=s['id']:
            assert s['visualIdentity'] not in rejected
            s['caseExcluded']='duplicate'
        active.append(s)
    active_ids={s['id'] for s in active};updated={s['id']:s for s in active}
    for path in [SITE/'public/catalog.json',CURATOR/'catalog.categorized.json',CURATOR/'catalog.cleaned.json']:
        source=catalog if path.parent==SITE/'public' else read(path)
        write(path,[{**s,**updated[s['id']]} for s in source if s['id'] in active_ids])
    retired=read(SITE/'public/retired-catalog.json')+removed
    assert len(retired)==len({s['id'] for s in retired})
    write(SITE/'public/retired-catalog.json',retired)
    write(CURATOR/'catalog.rejected.final.json',retired);write(CURATOR/'catalog.rejected.json',retired)
    collections=read(SITE/'public/collections.json');weights={'common':70,'rare':20,'epic':8,'legendary':1.8,'mythic':.2}
    for c in collections:
        pool=[s for s in active if s['collectionId']==c['id'] and not s.get('caseExcluded')]
        c['count']=len(pool)
        c['preview']=[next(s for s in pool if s['rarity']==r) for r in weights if any(s['rarity']==r for s in pool)]
        c['rarityCounts']={r:sum(s['rarity']==r for s in pool) for r in weights}
        total=sum(weights[r] for r,n in c['rarityCounts'].items() if n)
        c['odds']={r:round(weights[r]/total*100,4) for r,n in c['rarityCounts'].items() if n}
        if pool:c['cover']=pool[0]['url']
    write(SITE/'public/collections.json',[c for c in collections if c['count']])
    summary=read(SITE/'public/curation-report.json');summary.update(retained=len(active),removed=len(retired),families=dict(Counter(s['family'] for s in active)))
    summary['classicsPolicy']={'retired':len(removed),'duplicateAliases':sum(bool(s.get('caseExcluded')) for s in active),'manualKeepsProtected':True,'threshold':.96,'cost':read(CURATOR/'classics_filter_v4/status.json')['cost']}
    summary['classicsPolicy']['verificationCost']=read(CURATOR/'classics_verify_v5/status.json')['cost']
    summary['artNormalization']={'trimmed':sum(bool(s.get('artSourceUrl')) for s in active),'kekwVisiblePixels':[frame.width,frame.height]}
    write(SITE/'public/curation-report.json',summary)
    source_summary=read(CURATOR/'category_review/summary.json');source_summary.update(retained=len(active),removed=len(retired),families=summary['families']);write(CURATOR/'category_review/summary.json',source_summary)
    review=[{**s,**updated[s['id']]} for s in read(CURATOR/'review/index.json') if s['id'] in active_ids]
    write(CURATOR/'review/index.json',review);_make_review_html(review,CURATOR/'review/index.html',.85)
    pending=[]
    for group in verification['groups'][1:]:
        results=read(CURATOR/'classics_verify_v5/results'/f"{group['id']}.json")['items']
        for item,result in zip(group['items'],results):
            if item['id'] not in active_ids or result['verdict']!='REVIEW':continue
            s=updated[item['id']]
            pending.append({**s,'decision':'UNCERTAIN','confidence':result['confidence'],'description':result['reason'],'suggested_category':'classic','flags':['ambiguous_template_not_auto_deleted'],'representative':'','url':art_path(s).as_uri()})
    write(CURATOR/'classics_verify_v5/pending.json',pending)
    _make_review_html(pending,CURATOR/'classics_verify_v5/review.html',.85)
    write(CURATOR/'classics_filter_v4/applied.json',{'removedIds':sorted(rejected),'duplicateAliases':summary['classicsPolicy']['duplicateAliases'],'backup':str(backup)})
    assert len(active)+len(removed)==original_count
    assert all(s.get('visualIdentity',s['id']) in active_ids for s in active)
    print(json.dumps({'retired':len(removed),'aliasesExcluded':summary['classicsPolicy']['duplicateAliases'],'available':sum(not s.get('caseExcluded') for s in active),'kekwPixels':[frame.width,frame.height]},ensure_ascii=False))

if __name__=='__main__':
    if '--apply' in sys.argv:apply()
    else:contact()
