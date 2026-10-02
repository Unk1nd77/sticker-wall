"""Trim transparent padding; enlarge visible static art without inventing image details."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import shutil
from PIL import Image

SITE=Path(__file__).resolve().parents[1]
CURATOR=Path('/Users/dmitriy/Downloads/sticker_curator')
def read(path):return json.loads(path.read_text())
def write(path,obj):path.write_text(json.dumps(obj,ensure_ascii=False))

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--apply',action='store_true')
    parser.add_argument('--animated-only',action='store_true')
    args=parser.parse_args()
    items=read(SITE/'public/catalog.json')
    assets=SITE/'public/assets/normalized'
    assets.mkdir(parents=True,exist_ok=True)
    changes={}
    for index,item in enumerate(items,1):
        path=SITE/'public'/item['url'].lstrip('/') if item['url'].startswith('/') else CURATOR/'cache/originals'/(item['id'].replace(':','_')+'.webp')
        with Image.open(path) as image:
            frames=getattr(image,'n_frames',1)
            if frames>1:
                # Full motion union, never a representative frame's tight crop.
                # Leave long animations untouched rather than guessing their motion bounds.
                if frames>160:continue
                boxes=[]
                for number in range(frames):
                    image.seek(number)
                    bbox=image.convert('RGBA').getchannel('A').getbbox()
                    if bbox:boxes.append(bbox)
                if not boxes:continue
                left=min(b[0] for b in boxes);top=min(b[1] for b in boxes)
                right=max(b[2] for b in boxes);bottom=max(b[3] for b in boxes)
                if max(right-left,bottom-top)/max(image.size)<.92:
                    changes[item['id']]={'renderBounds':{'x':left,'y':top,'width':right-left,'height':bottom-top,'sourceWidth':image.width,'sourceHeight':image.height}}
                continue
            if args.animated_only:continue
            frame=image.convert('RGBA')
            bbox=frame.getchannel('A').getbbox()
            if not bbox:continue
            left,top,right,bottom=bbox
            ratio=max(right-left,bottom-top)/max(frame.width,frame.height)
            if ratio>=.92:continue
            cropped=frame.crop(bbox)
            output=assets/(item['id'].replace(':','_')+'.webp')
            # Canvas/HTML do the final scaling. Preserve original pixels losslessly.
            cropped.save(output,'WEBP',lossless=True)
            changes[item['id']]={'url':'/assets/normalized/'+output.name,
                'artSourceUrl':item.get('artSourceUrl',item['url']),
                'contentBounds':{'x':left,'y':top,'width':right-left,'height':bottom-top,
                                 'sourceWidth':frame.width,'sourceHeight':frame.height},
                'width':cropped.width,'height':cropped.height}
        if index%3000==0:print(f'Art bounds {index}/{len(items)}',flush=True)
    if args.apply:
        backup=CURATOR/'backups'/datetime.now().strftime('art-normalization-%Y%m%d-%H%M%S-%f')
        paths=[SITE/'public/catalog.json',SITE/'public/collections.json',CURATOR/'catalog.categorized.json',CURATOR/'catalog.cleaned.json']
        for path in paths:
            if not path.exists():continue
            target=backup/('site' if path.is_relative_to(SITE) else 'curator')/path.relative_to(SITE if path.is_relative_to(SITE) else CURATOR)
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(path,target)
        for path in paths:
            if path.name=='collections.json':continue
            write(path,[{**s,**changes.get(s['id'],{})} for s in read(path)])
        by_id={s['id']:s for s in read(SITE/'public/catalog.json')}
        collections=read(SITE/'public/collections.json')
        replacements={s['url']:changes[s['id']]['url'] for s in items if s['id'] in changes and 'url' in changes[s['id']]}
        for collection in collections:
            collection['preview']=[by_id[s['id']] for s in collection['preview']]
            collection['cover']=replacements.get(collection['cover'],collection['cover'])
        write(SITE/'public/collections.json',collections)
    out=CURATOR/'art_normalization'
    out.mkdir(exist_ok=True)
    write(out/'changes.json',changes)
    print(json.dumps({'trimmed':len(changes),'applied':args.apply}),flush=True)

if __name__=='__main__':main()
