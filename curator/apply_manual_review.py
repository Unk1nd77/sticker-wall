"""Apply an exported manual review without removing original image files."""
import argparse
from collections import Counter
from datetime import datetime
import json
from pathlib import Path
import shutil

from sticker_curator import _make_review_html, load_json, save_json


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("decisions", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    review = root / "review/index.json"
    html = root / "review/index.html"
    decisions = load_json(args.decisions)
    rows = load_json(review)
    catalog = load_json(root / "catalog.json")
    allowed = {"KEEP", "WRONG_COLLECTION", "UNCERTAIN", "REJECT", "BROKEN"}
    if not isinstance(decisions, dict) or set(decisions.values()) - allowed:
        raise ValueError("Invalid decision export")
    ids = {row["id"] for row in rows}
    if len(ids) != len(rows) or set(decisions) != ids:
        raise ValueError("Export IDs must exactly match the current review")
    catalog_ids = {item["id"] for item in catalog}
    if catalog_ids != ids or len(catalog_ids) != len(catalog):
        raise ValueError("Catalog and review IDs differ")

    removed_ids = {key for key, value in decisions.items() if value in {"REJECT", "BROKEN"}}
    merged = [{**row, "decision": decisions[row["id"]]} for row in rows]
    retained = [row for row in merged if row["id"] not in removed_ids]
    clean = [item for item in catalog if item["id"] not in removed_ids]
    rejected = [{**item, "reviewDecision": decisions[item["id"]]}
                for item in catalog if item["id"] in removed_ids]

    backup = root / "backups" / datetime.now().strftime("manual-review-%Y%m%d-%H%M%S-%f")
    backup.mkdir(parents=True, exist_ok=False)
    for source in [html, review, root / "catalog.json", root / "catalog.cleaned.json",
                   root / "catalog.rejected.json", root / "review/manual-decisions.json"]:
        if source.exists():
            destination = backup / source.relative_to(root)
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)
    shutil.copy2(args.decisions, backup / "review-decisions.json")
    save_json(backup / "review.with-manual-decisions.json", merged)
    save_json(root / "review/manual-decisions.json", decisions)
    save_json(root / "catalog.cleaned.json", clean)
    save_json(root / "catalog.rejected.json", rejected)
    save_json(review, retained)
    threshold = load_json(root / "config.json")["confidence_review_threshold"]
    _make_review_html(retained, html, threshold)

    assert len(load_json(review)) == len(clean) == len(catalog) - len(removed_ids)
    assert not ({row["id"] for row in load_json(review)} & removed_ids)
    print(json.dumps({"removed": len(removed_ids), "remaining": len(retained),
                      "decisions": dict(Counter(decisions.values())),
                      "backup": str(backup), "review": str(html)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
