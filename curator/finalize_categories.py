"""Apply the latest human decisions and image-based category review."""
from collections import Counter
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
def read(path):
    return json.loads(path.read_text())
def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2))

original = read(ROOT / 'catalog.json')
rows = read(ROOT / 'review/index.json')
latest = read(Path('/Users/dmitriy/Downloads/review-decisions (2).json'))
prior = read(ROOT / 'review/manual-decisions.json')
assert set(latest) == {x['id'] for x in rows}
decisions = {**prior, **latest}
assert set(decisions) == {x['id'] for x in original}
by_id = {x['id']: x for x in rows}
manifest = read(ROOT / 'category_review/manifest.json')
categories = read(ROOT / 'category_review/visual-categories.json')
numbers = [n for values in categories.values() for n in values]
assert len(numbers) == len(set(numbers))
assert all(1 <= n <= len(manifest) for n in numbers)
by_number = {n: category for category, values in categories.items() for n in values}
visual = {x['id']: by_number.get(x['number'], 'classic') for x in manifest}
recognized = {'pepe', 'cats', 'doge', 'wojak', 'troll', 'classic'}
clean, rejected, review = [], [], []
for item in original:
    decision = decisions[item['id']]
    if decision in {'REJECT', 'BROKEN'}:
        rejected.append({**item, 'reviewDecision': decision})
        continue
    row = by_id[item['id']]
    family = item['family']
    if decision == 'WRONG_COLLECTION':
        suggested = row.get('suggested_category')
        family = visual.get(item['id'], suggested if suggested in recognized else 'classic')
    elif decision == 'UNCERTAIN':
        assert item['id'] in visual
        family = visual[item['id']]
    clean.append({**item, 'family': family})
    review.append({**row, 'previousDecision': decision, 'decision': 'KEEP',
                   'family': family, 'suggested_category': family,
                   'categoryReview': 'image_review' if item['id'] in visual else
                                     'existing_visual_review' if decision == 'WRONG_COLLECTION' else 'human_keep'})
assert len(clean) + len(rejected) == len(original)
write(ROOT / 'catalog.categorized.json', clean)
write(ROOT / 'review/categorized.json', review)
write(ROOT / 'catalog.rejected.final.json', rejected)
write(ROOT / 'review/final-human-decisions.json', decisions)
summary = {'retained': len(clean), 'removed': len(rejected),
           'newly_removed': sum(v in {'REJECT','BROKEN'} for v in latest.values()),
           'move': sum(v == 'WRONG_COLLECTION' for v in latest.values()),
           'uncertain_reviewed': sum(v == 'UNCERTAIN' for v in latest.values()),
           'uncertain_classics': sum(latest[x] == 'UNCERTAIN' and v == 'classic' for x,v in visual.items()),
           'families': dict(Counter(x['family'] for x in clean)), 'paid_api_requests': 0}
write(ROOT / 'category_review/summary.json', summary)
print(json.dumps(summary,ensure_ascii=False))
