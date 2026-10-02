"""Create inspection-only contact sheets of potential higher-resolution KEKW variants."""
from pathlib import Path
import json,sys
import imagehash
from PIL import Image,ImageDraw,ImageOps
SITE=Path(__file__).resolve().parents[1]
CURATOR=Path('/Users/dmitriy/Downloads/sticker_curator')
sys.path.insert(0,str(CURATOR))
from sticker_curator import _representative_frame
items=[s for s in json.loads((SITE/'public/catalog.json').read_text()) if s['name'].lower()=='kekw']
out=CURATOR/'art_normalization';out.mkdir(exist_ok=True)
rows=[]
for start in range(0,len(items),30):
    subset=items[start:start+30]
    canvas=Image.new('RGB',(6*180,((len(subset)+5)//6)*210),'#ededed');draw=ImageDraw.Draw(canvas)
    for i,s in enumerate(subset):
        path=SITE/'public'/s['url'].lstrip('/') if s['url'].startswith('/') else CURATOR/'cache/originals'/(s['id'].replace(':','_')+'.webp')
        with Image.open(path) as image:frame,n=_representative_frame(image)
        bbox=frame.getchannel('A').getbbox()
        if bbox:frame=frame.crop(bbox)
        dimensions=frame.size
        frame=ImageOps.contain(frame,(170,170));x,y=(i%6)*180,(i//6)*210
        canvas.paste(frame,(x,y),frame)
        draw.text((x,y+171),f'{start+i+1}: {dimensions[0]}x{dimensions[1]} f{n}',fill='black')
        draw.text((x,y+188),s.get('creator','')[:24],fill='black')
        rows.append({'code':start+i+1,**s,'visibleDimensions':dimensions,'frames':n})
    canvas.save(out/f'kekw-{start//30+1}.jpg')
(out/'kekw.json').write_text(json.dumps(rows,ensure_ascii=False))
print(json.dumps({'examples':len(items),'sheets':(len(items)+29)//30}))
def art(s):
    path=SITE/'public'/s['url'].lstrip('/') if s['url'].startswith('/') else CURATOR/'cache/originals'/(s['id'].replace(':','_')+'.webp')
    with Image.open(path) as image:frame,n=_representative_frame(image)
    bbox=frame.getchannel('A').getbbox()
    return frame.crop(bbox) if bbox else frame
target=next(s for s in items if s['id']=='7tv:01HCZ4G7X00002P0ZDTYVGYHBY')
target_frame=art(target);target_hash=imagehash.phash(target_frame)
matches=[]
for s in items:
    frame=art(s)
    if min(frame.size)<80:continue
    distance=target_hash-imagehash.phash(frame)
    matches.append((distance,s,frame))
matches.sort(key=lambda t:t[0])
canvas=Image.new('RGB',(4*240,2*260),'#ededed');draw=ImageDraw.Draw(canvas)
chosen=[(0,target,target_frame)]+matches[:7]
for number,(distance,s,frame) in enumerate(chosen):
    dimensions=frame.size;frame=ImageOps.contain(frame,(220,220));x,y=number%4*240,number//4*260
    canvas.paste(frame,(x,y),frame)
    draw.text((x,y+222),f'{number}: d{distance} {dimensions}',fill='black')
    draw.text((x,y+238),s.get('creator','')[:26],fill='black')
canvas.save(out/'kekw-nearest.jpg')
(out/'kekw-nearest.json').write_text(json.dumps([{'distance':int(d),**s} for d,s,f in chosen],ensure_ascii=False))
