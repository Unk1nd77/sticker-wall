"""Make image-only category sheets from originals, preserving transparency."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parent
decisions = json.loads(Path('/Users/dmitriy/Downloads/review-decisions (2).json').read_text())
rows = json.loads((ROOT / 'review/index.json').read_text())
meta = {x['id']: x for x in json.loads((ROOT / 'image_meta.json').read_text())}
pending = [x for x in rows if decisions[x['id']] == 'UNCERTAIN']
pending += [x for x in rows if decisions[x['id']] == 'WRONG_COLLECTION'
            and x.get('suggested_category') in {'not_meme', 'uncertain', 'broken', 'empty', None}]
out = ROOT / 'category_review'
out.mkdir(exist_ok=True)
manifest = []
for start in range(0, len(pending), 36):
    batch = pending[start:start+36]
    sheet = Image.new('RGB', (960, 1080), '#d6d6d6')
    draw = ImageDraw.Draw(sheet)
    for i, row in enumerate(batch):
        x, y = (i % 6)*160, (i//6)*180
        # No filenames, old families or AI descriptions are shown to the reviewer.
        draw.rectangle((x, y, x+159, y+159), fill='#f4f4f4')
        source = ROOT / meta[row['id']]['original']
        try:
            with Image.open(source) as original:
                frames = getattr(original, 'n_frames', 1)
                original.seek(frames//2)
                frame = original.convert('RGBA')
                box = frame.getchannel('A').getbbox()
                if box:
                    frame = frame.crop(box)
                frame = ImageOps.contain(frame, (150, 150))
                sheet.paste(frame, (x+(160-frame.width)//2, y+(160-frame.height)//2), frame)
        except Exception as exc:
            draw.text((x+5,y+65), type(exc).__name__, fill='black')
        number = start+i+1
        draw.text((x+7,y+164), str(number), fill='black')
        manifest.append({'number':number,'id':row['id'],'sheet':start//36+1})
    sheet.save(out / f'sheet-{start//36+1:02d}.jpg', quality=92)
(out / 'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
print(f'{len(pending)} images, {(len(pending)+35)//36} sheets: {out}')
