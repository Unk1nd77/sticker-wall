from datetime import datetime
import json
from pathlib import Path
import shutil
from sticker_curator import _make_review_html, save_json

ROOT = Path(__file__).resolve().parent
SITE = Path('/Users/dmitriy/Documents/ChatGPT/Bullshit.capital/sticker-wall')
def read(path):
    return json.loads(path.read_text())

backup = ROOT / 'backups' / datetime.now().strftime('categorized-review-%Y%m%d-%H%M%S-%f')
backup.mkdir(parents=True)
for name in ['review/index.html','review/index.json','review/manual-decisions.json',
             'catalog.cleaned.json','catalog.rejected.json']:
    source = ROOT / name
    if source.exists():
        target = backup / name
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(source,target)
shutil.copy2(Path('/Users/dmitriy/Downloads/review-decisions (2).json'),backup / 'review-decisions (2).json')
catalog = read(SITE / 'public/catalog.json')
by_id = {x['id']:x for x in catalog}
rows = read(ROOT / 'review/categorized.json')
assert set(by_id) == {x['id'] for x in rows}
rows = [{**row,'collectionId':by_id[row['id']]['collectionId'],
         'collectionName':by_id[row['id']]['collectionName'],
         'fits_current_collection':True} for row in rows]
save_json(ROOT / 'review/index.json',rows)
_make_review_html(rows,ROOT / 'review/index.html',read(ROOT / 'config.json')['confidence_review_threshold'])
save_json(ROOT / 'catalog.cleaned.json',catalog)
save_json(ROOT / 'catalog.rejected.json',read(ROOT / 'catalog.rejected.final.json'))
save_json(ROOT / 'review/manual-decisions.json',read(ROOT / 'review/final-human-decisions.json'))
print(f'Review updated: {len(rows)} retained, all categories resolved. Backup: {backup}')
