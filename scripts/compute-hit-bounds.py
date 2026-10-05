"""Measure each sticker's visible box (union over animation frames) and store it as hitBounds: collisions only, drawing is untouched."""
import argparse
import json
from pathlib import Path
from PIL import Image

SITE=Path(__file__).resolve().parents[1]
ORIGINALS=SITE/'materials/sticker_curator/cache/originals'
ALPHA_FLOOR=24   # fainter pixels are halo, not sticker
MAX_FRAMES=160

def visible_box(path):
    with Image.open(path) as image:
        frames=min(getattr(image,'n_frames',1),MAX_FRAMES)
        boxes=[]
        for number in range(frames):
            image.seek(number)
            alpha=image.convert('RGBA').getchannel('A').point(lambda a:255 if a>=ALPHA_FLOOR else 0)
            box=alpha.getbbox()
            if box:boxes.append(box)
        if not boxes:return None
        left=min(b[0] for b in boxes);top=min(b[1] for b in boxes)
        right=max(b[2] for b in boxes);bottom=max(b[3] for b in boxes)
        return {'x':left,'y':top,'width':right-left,'height':bottom-top,'sourceWidth':image.width,'sourceHeight':image.height}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--collection',help='one collection id; omit to measure every collection')
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    catalog=SITE/'public/catalog.json'
    items=json.loads(catalog.read_text())
    done=skipped=0;shrink=[]
    for item in items:
        if args.collection and item['collectionId']!=args.collection:continue
        path=SITE/'public'/item['url'].lstrip('/') if item['url'].startswith('/') else ORIGINALS/(item['id'].replace(':','_')+'.webp')
        box=visible_box(path) if path.exists() else None
        if not box:skipped+=1;continue
        item['hitBounds']=box;done+=1
        side=max(box['width'],box['height'])
        shrink.append(1-box['width']*box['height']/(side*side))
    shrink.sort()
    print(f'{args.collection or "all collections"}: measured {done}, skipped {skipped}')
    if shrink:print(f'footprint area saved vs square: median {shrink[len(shrink)//2]:.0%}, max {shrink[-1]:.0%}, stickers saving >25%: {sum(s>.25 for s in shrink)}')
    if args.apply:catalog.write_text(json.dumps(items,ensure_ascii=False,separators=(',',':')))

if __name__=='__main__':main()
