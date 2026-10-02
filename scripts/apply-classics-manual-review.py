"""Apply an exact manual-review export, preserving source images and account data."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import shutil
import sys

SITE = Path(__file__).resolve().parents[1]
CURATOR = Path('/Users/dmitriy/Downloads/sticker_curator')
sys.path.insert(0, str(CURATOR))
from sticker_curator import _make_review_html


def read(path):
    return json.loads(path.read_text())


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('decisions', type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    decisions = read(args.decisions)
    digest = hashlib.sha256(args.decisions.read_bytes()).hexdigest()
    out = CURATOR / 'classics_verify_v5'
    applied_path = out / 'manual-applied.json'
    if applied_path.exists():
        previous = read(applied_path)
        if previous['sha256'] == digest:
            print(json.dumps({'alreadyApplied': True, **previous}, ensure_ascii=False))
            return
        raise ValueError('A different manual batch was already applied')
    assert isinstance(decisions, dict) and set(decisions.values()) <= {'KEEP', 'REJECT'}
    pending = read(out / 'pending.json')
    assert len(pending) == len(decisions) and {s['id'] for s in pending} == set(decisions)
    catalog = read(SITE / 'public/catalog.json')
    retired = read(SITE / 'public/retired-catalog.json')
    active_ids = {s['id'] for s in catalog}
    assert set(decisions) <= active_ids
    rejected = {id for id, decision in decisions.items() if decision == 'REJECT'}
    kept = set(decisions) - rejected
    active = []
    removed = []
    for sticker in catalog:
        if sticker['id'] in rejected:
            removed.append({**sticker, 'retired': True, 'reviewDecision': 'REJECT',
                            'manualReviewDecision': 'REJECT', 'manualReviewSource': args.decisions.name,
                            'retirementReason': 'Explicit human review: rejected',
                            'collectionId': '', 'collectionName': 'Архив · исключён из кейсов'})
        else:
            approved = {'manualReviewDecision': 'KEEP', 'manualReviewSource': args.decisions.name} if sticker['id'] in kept else {}
            active.append({**sticker, **approved})
    updated = {s['id']: s for s in active}
    assert all(s.get('visualIdentity', s['id']) in updated for s in active), 'Canonical image would be missing'
    archive = retired + removed
    assert len(active) + len(archive) == 25025
    assert len(archive) == len({s['id'] for s in archive})
    assert not (set(updated) & {s['id'] for s in archive})
    collections = read(SITE / 'public/collections.json')
    weights = {'common': 70, 'rare': 20, 'epic': 8, 'legendary': 1.8, 'mythic': .2}
    for collection in collections:
        pool = [s for s in active if s['collectionId'] == collection['id'] and not s.get('caseExcluded')]
        assert pool, 'Manual review must not remove an entire case without handling its aliases'
        collection['count'] = len(pool)
        collection['rarityCounts'] = dict(Counter(s['rarity'] for s in pool))
        collection['rarityCounts'] = {r: collection['rarityCounts'].get(r, 0) for r in weights}
        collection['preview'] = [next(s for s in pool if s['rarity'] == r) for r, n in collection['rarityCounts'].items() if n]
        total = sum(weights[r] for r, n in collection['rarityCounts'].items() if n)
        collection['odds'] = {r: round(weights[r] / total * 100, 4) for r, n in collection['rarityCounts'].items() if n}
        if not any(s['url'] == collection['cover'] for s in pool):
            collection['cover'] = pool[0]['url']
    result = {'sha256': digest, 'source': args.decisions.name, 'kept': len(kept),
              'retired': len(removed), 'keptIds': sorted(kept), 'removedIds': sorted(rejected),
              'available': sum(not s.get('caseExcluded') for s in active),
              'completedAt': datetime.now(timezone.utc).isoformat()}
    print(json.dumps({k: v for k, v in result.items() if not k.endswith('Ids')}, ensure_ascii=False))
    if not args.apply:
        return
    backup = CURATOR / 'backups' / datetime.now().strftime('classics-manual-%Y%m%d-%H%M%S-%f')
    paths = [SITE / 'public' / name for name in ('catalog.json', 'retired-catalog.json', 'collections.json', 'curation-report.json')]
    paths += [CURATOR / name for name in ('catalog.categorized.json', 'catalog.cleaned.json', 'catalog.rejected.final.json',
              'catalog.rejected.json', 'category_review/summary.json', 'review/index.json', 'review/index.html',
              'review/manual-decisions.json', 'classics_verify_v5/pending.json', 'classics_verify_v5/review.html')]
    for path in paths:
        if path.exists():
            root = SITE if path.is_relative_to(SITE) else CURATOR
            dest = backup / ('site' if root == SITE else 'curator') / path.relative_to(root)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, dest)
    shutil.copy2(args.decisions, backup / args.decisions.name)
    result['backup'] = str(backup)
    write(SITE / 'public/catalog.json', active)
    write(SITE / 'public/retired-catalog.json', archive)
    write(SITE / 'public/collections.json', collections)
    for name in ('catalog.categorized.json', 'catalog.cleaned.json'):
        source = read(CURATOR / name)
        assert {s['id'] for s in source} == active_ids
        write(CURATOR / name, [{**s, **updated[s['id']]} for s in source if s['id'] in updated])
    for name in ('catalog.rejected.final.json', 'catalog.rejected.json'):
        write(CURATOR / name, archive)
    report = read(SITE / 'public/curation-report.json')
    families = dict(Counter(s['family'] for s in active))
    report.update(retained=len(active), removed=len(archive), families=families,
                  decisionsSource=args.decisions.name, builtAt=result['completedAt'],
                  manualClassicsReview={k: v for k, v in result.items() if k not in ('backup', 'keptIds', 'removedIds')})
    report['classicsPolicy']['duplicateAliases'] = sum(bool(s.get('caseExcluded')) for s in active)
    report['artNormalization']['trimmed'] = sum(bool(s.get('artSourceUrl')) for s in active)
    write(SITE / 'public/curation-report.json', report)
    summary = read(CURATOR / 'category_review/summary.json')
    summary.update(retained=len(active), removed=len(archive), families=families,
                   manualClassicsReview=report['manualClassicsReview'])
    write(CURATOR / 'category_review/summary.json', summary)
    manual = read(CURATOR / 'review/manual-decisions.json')
    manual.update(decisions)
    write(CURATOR / 'review/manual-decisions.json', manual)
    review = []
    for row in read(CURATOR / 'review/index.json'):
        if row['id'] not in updated:
            continue
        row = {**row, **updated[row['id']]}
        if row['id'] in kept:
            row.update(decision='KEEP', confidence=1, manualProtected=True)
        review.append(row)
    write(CURATOR / 'review/index.json', review)
    _make_review_html(review, CURATOR / 'review/index.html', .85)
    resolved = [{**s, 'decision': decisions[s['id']], 'manualReviewed': True} for s in pending]
    write(out / 'manual-reviewed.json', resolved)
    write(out / 'pending.json', [])
    _make_review_html([s for s in resolved if s['decision'] == 'KEEP'], out / 'review.html', .85)
    shutil.copy2(args.decisions, out / 'manual-decisions.json')
    write(applied_path, result)
    print(json.dumps({'applied': True, 'backup': str(backup)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
