"""Check actual image bytes, restore broken previews without any AI/API charges."""
import argparse
import asyncio
from collections import Counter
from datetime import datetime, timezone
import io
import json
from pathlib import Path
from PIL import Image, ImageStat
import httpx

SITE = Path(__file__).resolve().parents[1]
CURATOR = Path('/Users/dmitriy/Downloads/sticker_curator')
OUT = CURATOR / 'image_health'

def read(path):
    return json.loads(path.read_text())

def visible_frame(raw):
    with Image.open(io.BytesIO(raw)) as image:
        if image.width * image.height > 20_000_000:
            raise ValueError('Image exceeds pixel limit')
        n = getattr(image, 'n_frames', 1)
        samples = min(n,32)
        indices = sorted({0, n-1, *(round(i*(n-1)/max(1,samples-1)) for i in range(samples))})
        best, score = None, 0
        for index in indices:
            image.seek(index)
            frame = image.convert('RGBA')
            alpha = frame.getchannel('A')
            pixels = sum(alpha.histogram()[9:])
            if not pixels:
                continue
            # Fully uniform rectangles are empty backgrounds, not sticker art.
            if alpha.getextrema()[0] == alpha.getextrema()[1] and max(ImageStat.Stat(frame.convert('RGB')).var) < .01:
                continue
            if pixels > score:
                best, score = frame.copy(), pixels
        if best is None:
            raise ValueError('No visible/nonuniform frame')
        return best, n

async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--limit', type=int)
    parser.add_argument('--concurrency', type=int, default=32)
    args = parser.parse_args()
    items = read(SITE / 'public/catalog.json')
    if args.limit:
        # Include the specific reported sticker in a small diagnostic probe.
        items.sort(key=lambda x: x.get('sourceId') != '01F6MYGA9R000F76KNAAV8Z5SG')
        items = items[:args.limit]
    OUT.mkdir(exist_ok=True)
    recovered = SITE / 'public/assets/recovered'
    recovered.mkdir(parents=True,exist_ok=True)
    result, done = {}, 0
    sem = asyncio.Semaphore(args.concurrency)
    limits = httpx.Limits(max_connections=args.concurrency,max_keepalive_connections=args.concurrency)
    async with httpx.AsyncClient(limits=limits, timeout=httpx.Timeout(20,connect=10),follow_redirects=True) as client:
        async def fetch(url):
            last = ''
            for attempt in range(3):
                try:
                    response = await client.get(url)
                    if response.status_code == 200:
                        frame, frames = await asyncio.to_thread(visible_frame,response.content)
                        return frame, {'url':url,'http':200,'frames':frames,'bytes':len(response.content)}
                    last = f'HTTP {response.status_code}'
                    if response.status_code in {404,410}:
                        break
                except ValueError as exc:
                    return None, {'url':url,'error':str(exc),'kind':'empty'}
                except (OSError,httpx.HTTPError) as exc:
                    last = f'{type(exc).__name__}: {exc}'
                await asyncio.sleep(1+attempt)
            return None, {'url':url,'error':last,'kind':'unavailable'}

        async def one(item):
            nonlocal done
            async with sem:
                old_url = item['url']
                if old_url.startswith('/'):
                    try:
                        frame, frames = await asyncio.to_thread(visible_frame,(SITE / 'public' / old_url.lstrip('/')).read_bytes())
                        record = {'status':'ok','url':old_url,'frames':frames}
                    except Exception as exc:
                        record = {'status':'unresolved','url':old_url,'error':str(exc)}
                else:
                    frame, check = await fetch(old_url)
                    record = {'status':'ok' if frame is not None else 'unresolved','url':old_url,'check':check}
                    if frame is None:
                        attempts = []
                        candidates = []
                        if old_url.endswith('/4x_static.webp'):
                            candidates = [old_url.replace('/4x_static.webp','/'+file) for file in ['4x.webp','2x_static.webp','2x.webp']]
                        for candidate in candidates:
                            frame, checked = await fetch(candidate)
                            attempts.append(checked)
                            if frame is not None:
                                break
                        if frame is None:
                            cache = CURATOR / 'cache/originals' / (item['id'].replace(':','_')+'.webp')
                            try:
                                frame, frames = await asyncio.to_thread(visible_frame,cache.read_bytes())
                                attempts.append({'url':'cached_original','frames':frames})
                            except Exception as exc:
                                attempts.append({'url':'cached_original','error':str(exc)})
                        record['recoveryAttempts'] = attempts
                        if frame is not None:
                            filename = item['id'].replace(':','_')+'.webp'
                            target = recovered / filename
                            await asyncio.to_thread(frame.save,target,'WEBP',lossless=True)
                            # Verify the exact local artifact that will be served after deploy.
                            await asyncio.to_thread(visible_frame,target.read_bytes())
                            record.update(status='recovered',newUrl='/assets/recovered/'+filename)
                result[item['id']] = record
                done += 1
                if done % 500 == 0 or done == len(items):
                    counts = dict(Counter(x['status'] for x in result.values()))
                    print(f'{done}/{len(items)} {json.dumps(counts)}',flush=True)
                    (OUT / 'progress.json').write_text(json.dumps({'checked':done,'total':len(items),'counts':counts}))
        await asyncio.gather(*(one(item) for item in items))
    name = 'probe.json' if args.limit else 'audit.json'
    (OUT / name).write_text(json.dumps(result,ensure_ascii=False,indent=2))
    summary = {'checked':len(result),'counts':dict(Counter(x['status'] for x in result.values())),
               'completedAt':datetime.now(timezone.utc).isoformat(),'paidApiRequests':0}
    (OUT / name.replace('.json','-summary.json')).write_text(json.dumps(summary,indent=2))
    print(json.dumps(summary),flush=True)

if __name__ == '__main__':
    asyncio.run(main())
