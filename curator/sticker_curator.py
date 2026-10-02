#!/usr/bin/env python3
from __future__ import annotations

import argparse
import asyncio
import base64
import csv
import hashlib
import html
import io
import json
import math
import mimetypes
import os
import re
import shutil
import statistics
import sys
import time
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Optional
from urllib.parse import urlparse

import httpx
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageStat

try:
    import imagehash
except ImportError:
    imagehash = None


DEFAULT_CONFIG = {
    "first_pass_model": "gpt-6-luna",
    "second_pass_model": "gpt-6-sol",
    "sheet_cols": 8,
    "sheet_rows": 8,
    "tile_px": 144,
    "label_px": 22,
    "download_concurrency": 32,
    "request_concurrency": 4,
    "confidence_review_threshold": 0.65,
    "near_duplicate_phash_distance": 3,
    "categories": [
        "pepe", "cats", "doge", "wojak", "troll", "classic",
        "other_meme", "not_meme", "broken", "empty", "uncertain"
    ],
}

FAMILY_ALIASES = {
    "genesis": "classic",
    "pepe": "pepe",
    "cats": "cats",
    "doge": "doge",
    "wojak": "wojak",
    "troll": "troll",
    "classic": "classic",
}

ALLOWED_DECISIONS = ["KEEP", "WRONG_COLLECTION", "REJECT", "BROKEN", "UNCERTAIN"]


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    tmp.replace(path)


def load_config(path: Optional[Path]) -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    if path and path.exists():
        cfg.update(load_json(path))
    return cfg


def slug(s: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9._-]+", "_", s)
    return s[:160] or "item"


def catalog_stats(items: list[dict[str, Any]]) -> dict[str, Any]:
    fields = Counter(k for x in items for k in x.keys())
    sources = Counter(x.get("source") for x in items)
    families = Counter(x.get("family") for x in items)
    collections = Counter(x.get("collectionId") for x in items)
    schemes = Counter(urlparse(x.get("url", "")).scheme or "relative" for x in items)
    ids = [x.get("id") for x in items]
    urls = [x.get("url") for x in items]
    return {
        "count": len(items),
        "sources": sources,
        "families": families,
        "collection_count": len(collections),
        "collections": collections,
        "url_schemes": schemes,
        "duplicate_ids": len(ids) - len(set(ids)),
        "duplicate_urls": len(urls) - len(set(urls)),
        "fields": fields,
    }


def cmd_inspect(args: argparse.Namespace) -> None:
    items = load_json(Path(args.catalog))
    stats = catalog_stats(items)
    print(f"items: {stats['count']}")
    print(f"sources: {dict(stats['sources'])}")
    print(f"families: {dict(stats['families'])}")
    print(f"collections: {stats['collection_count']}")
    print(f"url schemes: {dict(stats['url_schemes'])}")
    print(f"duplicate ids: {stats['duplicate_ids']}")
    print(f"duplicate urls: {stats['duplicate_urls']}")
    if args.out:
        serializable = {
            **stats,
            "sources": dict(stats["sources"]),
            "families": dict(stats["families"]),
            "collections": dict(stats["collections"]),
            "url_schemes": dict(stats["url_schemes"]),
            "fields": dict(stats["fields"]),
        }
        save_json(Path(args.out), serializable)


def _extension_from_url(url: str) -> str:
    ext = Path(urlparse(url).path).suffix.lower()
    return ext if ext in {".png", ".jpg", ".jpeg", ".webp", ".gif"} else ".img"


def _animated_fallback_url(url: str) -> Optional[str]:
    """For 7TV static previews that are fully transparent, try the non-static asset."""
    if "/4x_static.webp" in url:
        return url.replace("/4x_static.webp", "/4x.webp")
    return None


def _item_cache_path(cache_dir: Path, item: dict[str, Any]) -> Path:
    sid = slug(str(item.get("id", "unknown")))
    return cache_dir / "originals" / f"{sid}{_extension_from_url(item.get('url',''))}"


def _representative_path(cache_dir: Path, item: dict[str, Any]) -> Path:
    sid = slug(str(item.get("id", "unknown")))
    return cache_dir / "representatives" / f"{sid}.png"


def _alpha_bbox(img: Image.Image) -> Optional[tuple[int, int, int, int]]:
    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A")
    return alpha.getbbox()


def _visible_fraction(img: Image.Image) -> float:
    rgba = img.convert("RGBA")
    alpha = rgba.getchannel("A")
    hist = alpha.histogram()
    visible = sum(hist[4:])
    return visible / max(1, rgba.width * rgba.height)


def _is_nearly_uniform(img: Image.Image) -> bool:
    rgba = img.convert("RGBA")
    bg = Image.new("RGBA", rgba.size, (240, 240, 240, 255))
    bg.alpha_composite(rgba)
    rgb = bg.convert("RGB").resize((64, 64))
    stat = ImageStat.Stat(rgb)
    return max(stat.var) < 3.0


def _representative_frame(img: Image.Image) -> tuple[Image.Image, int]:
    """Pick an informative frame from an animation instead of blindly using frame 0."""
    n = getattr(img, "n_frames", 1)
    if n <= 1:
        img.seek(0)
        return img.convert("RGBA"), 1

    # At most 9 evenly spaced samples. Score by visible area + entropy-like variance.
    indices = sorted(set(round(i * (n - 1) / min(8, n - 1)) for i in range(min(9, n))))
    best_score = -1.0
    best = None
    for idx in indices:
        try:
            img.seek(idx)
            fr = img.convert("RGBA")
            vis = _visible_fraction(fr)
            thumb = fr.copy()
            thumb.thumbnail((96, 96))
            bg = Image.new("RGBA", thumb.size, (240, 240, 240, 255))
            bg.alpha_composite(thumb)
            var = sum(ImageStat.Stat(bg.convert("RGB")).var) / 3.0
            score = vis * 100.0 + min(var, 1000.0) / 1000.0
            if score > best_score:
                best_score = score
                best = fr.copy()
        except Exception:
            continue
    if best is None:
        img.seek(0)
        best = img.convert("RGBA")
    return best, n


def _analyze_and_make_representative(original: Path, representative: Path) -> dict[str, Any]:
    result: dict[str, Any] = {
        "status": "ok",
        "error": None,
        "width": None,
        "height": None,
        "frames": 0,
        "visible_fraction": 0.0,
        "sha256": None,
        "phash": None,
        "representative": str(representative),
    }
    try:
        raw = original.read_bytes()
        result["sha256"] = hashlib.sha256(raw).hexdigest()
        with Image.open(io.BytesIO(raw)) as im:
            fr, nframes = _representative_frame(im)
            result["width"] = im.width
            result["height"] = im.height
            result["frames"] = nframes
            result["visible_fraction"] = round(_visible_fraction(fr), 6)
            if im.width < 8 or im.height < 8:
                result["status"] = "broken"
                result["error"] = "image_too_small"
            elif _alpha_bbox(fr) is None or result["visible_fraction"] < 0.0005:
                result["status"] = "empty"
                result["error"] = "fully_or_nearly_transparent"
            elif _is_nearly_uniform(fr):
                # Keep it reviewable; some valid emotes are intentionally simple.
                result["status"] = "suspicious_blank"
                result["error"] = "nearly_uniform"

            representative.parent.mkdir(parents=True, exist_ok=True)
            # Fit into a square canvas. A neutral background is easier for vision than transparency.
            canvas = Image.new("RGB", (256, 256), (242, 242, 242))
            sticker = fr.copy()
            bbox = _alpha_bbox(sticker)
            if bbox:
                sticker = sticker.crop(bbox)
            sticker.thumbnail((236, 236), Image.Resampling.LANCZOS)
            x = (256 - sticker.width) // 2
            y = (256 - sticker.height) // 2
            layer = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
            layer.alpha_composite(sticker, (x, y))
            canvas.paste(layer.convert("RGB"), (0, 0))
            canvas.save(representative, "PNG", optimize=True)

            if imagehash is not None:
                result["phash"] = str(imagehash.phash(canvas))
    except Exception as e:
        result["status"] = "broken"
        result["error"] = f"decode_error: {type(e).__name__}: {e}"
    return result


async def _download_one(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    item: dict[str, Any],
    cache_dir: Path,
    asset_root: Optional[Path],
    timeout: float,
) -> dict[str, Any]:
    item_id = str(item.get("id"))
    url = str(item.get("url", ""))
    original = _item_cache_path(cache_dir, item)
    representative = _representative_path(cache_dir, item)
    original.parent.mkdir(parents=True, exist_ok=True)

    meta: dict[str, Any] = {
        "id": item_id,
        "url": url,
        "resolved_url": url,
        "fallback_used": False,
        "original": str(original),
        "representative": str(representative),
        "download_status": "pending",
        "http_status": None,
        "download_error": None,
    }

    async def fetch_bytes(fetch_url: str) -> tuple[Optional[bytes], Optional[int], Optional[str]]:
        last_error = None
        last_status = None
        async with sem:
            for attempt in range(4):
                try:
                    r = await client.get(fetch_url, timeout=timeout, follow_redirects=True)
                    last_status = r.status_code
                    if r.status_code == 200 and r.content:
                        return r.content, r.status_code, None
                    last_error = f"HTTP {r.status_code}"
                    if r.status_code in {404, 410}:
                        break
                except Exception as e:
                    last_error = f"{type(e).__name__}: {e}"
                await asyncio.sleep(min(0.8 * (2 ** attempt), 5))
        return None, last_status, last_error

    async def try_animated_fallback(current_meta: dict[str, Any]) -> dict[str, Any]:
        fallback = _animated_fallback_url(url)
        if current_meta.get("status") != "empty" or not fallback:
            return current_meta

        raw, status_code, err = await fetch_bytes(fallback)
        current_meta["fallback_http_status"] = status_code
        current_meta["fallback_error"] = err
        if not raw:
            return current_meta

        tmp = original.with_suffix(original.suffix + ".fallback")
        fallback_rep = representative.with_name(representative.stem + ".fallback.png")
        try:
            tmp.write_bytes(raw)
            analyzed = _analyze_and_make_representative(tmp, fallback_rep)
            if analyzed.get("status") not in {"broken", "empty"}:
                os.replace(tmp, original)
                if fallback_rep.exists():
                    os.replace(fallback_rep, representative)
                current_meta.update(analyzed)
                current_meta["representative"] = str(representative)
                current_meta["download_status"] = (
                    "fallback_downloaded"
                    if current_meta.get("download_status") != "cached"
                    else "cached_fallback_downloaded"
                )
                current_meta["resolved_url"] = fallback
                current_meta["fallback_used"] = True
                current_meta["http_status"] = status_code
                current_meta["download_error"] = None
                return current_meta
        finally:
            if tmp.exists():
                tmp.unlink()
            if fallback_rep.exists():
                fallback_rep.unlink()
        return current_meta

    # Resume from already cached bytes. Empty cached static previews are retried via animation.
    if original.exists() and original.stat().st_size > 0:
        meta["download_status"] = "cached"
        meta.update(_analyze_and_make_representative(original, representative))
        return await try_animated_fallback(meta)

    parsed = urlparse(url)
    if not parsed.scheme:
        if asset_root is None:
            # This is not evidence that the sticker itself is broken; the local project root
            # simply was not supplied. Keep it out of automatic deletion.
            meta["download_status"] = "missing_local_root"
            meta["status"] = "unavailable"
            meta["download_error"] = "relative URL requires --asset-root"
            return meta
        local = asset_root / url.lstrip("/")
        if not local.exists():
            meta["download_status"] = "missing_local"
            meta["status"] = "unavailable"
            meta["download_error"] = f"not found: {local}"
            return meta
        original.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(local, original)
        meta["download_status"] = "copied_local"
        meta.update(_analyze_and_make_representative(original, representative))
        return meta

    raw, status_code, err = await fetch_bytes(url)
    meta["http_status"] = status_code
    if raw:
        original.write_bytes(raw)
        meta["download_status"] = "downloaded"
        meta.update(_analyze_and_make_representative(original, representative))
        return await try_animated_fallback(meta)

    meta["download_status"] = "failed"
    meta["status"] = "broken"
    meta["download_error"] = err
    return meta


async def _download_all(args: argparse.Namespace) -> None:
    items = load_json(Path(args.catalog))
    if args.limit:
        items = items[: args.limit]
    cfg = load_config(Path(args.config) if args.config else None)
    cache_dir = Path(args.cache)
    cache_dir.mkdir(parents=True, exist_ok=True)
    asset_root = Path(args.asset_root) if args.asset_root else None
    sem = asyncio.Semaphore(args.concurrency or cfg["download_concurrency"])
    headers = {"User-Agent": "StickerCurator/1.0 (+local catalog cleanup)"}
    limits = httpx.Limits(max_connections=max(8, sem._value), max_keepalive_connections=max(8, sem._value // 2))

    out_path = Path(args.out)
    previous: dict[str, Any] = {}
    if out_path.exists():
        try:
            previous = {x["id"]: x for x in load_json(out_path)}
        except Exception:
            previous = {}

    results = []
    async with httpx.AsyncClient(headers=headers, limits=limits) as client:
        tasks = []
        for item in items:
            old = previous.get(str(item.get("id")))
            if old and old.get("status") in {"ok", "suspicious_blank"} and Path(old.get("representative", "")).exists():
                results.append(old)
                continue
            tasks.append(_download_one(client, sem, item, cache_dir, asset_root, args.timeout))

        total = len(tasks)
        done = 0
        for coro in asyncio.as_completed(tasks):
            res = await coro
            results.append(res)
            done += 1
            if done % 100 == 0 or done == total:
                print(f"download/analyze {done}/{total}")
                save_json(out_path, results)

    by_id = {x["id"]: x for x in results}
    ordered = [by_id[str(x.get("id"))] for x in items if str(x.get("id")) in by_id]
    save_json(out_path, ordered)
    counts = Counter(x.get("status", "unknown") for x in ordered)
    fallback_count = sum(1 for x in ordered if x.get("fallback_used"))
    print("status:", dict(sorted(counts.items())))
    if fallback_count:
        print(f"7TV animated fallbacks recovered: {fallback_count}")
    print(f"saved {out_path}")


def cmd_download(args: argparse.Namespace) -> None:
    asyncio.run(_download_all(args))


def hamming_hex(a: str, b: str) -> int:
    return (int(a, 16) ^ int(b, 16)).bit_count()


def cmd_dedupe(args: argparse.Namespace) -> None:
    meta = load_json(Path(args.meta))
    cfg = load_config(Path(args.config) if args.config else None)
    max_dist = args.phash_distance if args.phash_distance is not None else cfg["near_duplicate_phash_distance"]

    exact: dict[str, list[str]] = defaultdict(list)
    phashes: list[tuple[str, str]] = []
    for x in meta:
        if x.get("sha256"):
            exact[x["sha256"]].append(x["id"])
        if x.get("phash") and x.get("status") not in {"broken", "empty"}:
            phashes.append((x["id"], x["phash"]))

    exact_groups = [ids for ids in exact.values() if len(ids) > 1]

    # Cheap bucketed near-dedupe: compare hashes sharing first 4 hex chars +/- exact bucket.
    # This intentionally favors precision over finding every near-duplicate.
    buckets: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for pair in phashes:
        buckets[pair[1][:4]].append(pair)
    near_pairs = []
    for bucket in buckets.values():
        if len(bucket) > 2000:
            bucket = bucket[:2000]
        for i in range(len(bucket)):
            id1, h1 = bucket[i]
            for j in range(i + 1, len(bucket)):
                id2, h2 = bucket[j]
                d = hamming_hex(h1, h2)
                if d <= max_dist:
                    near_pairs.append({"a": id1, "b": id2, "distance": d})

    out = {"exact_groups": exact_groups, "near_pairs": near_pairs, "phash_distance": max_dist}
    save_json(Path(args.out), out)
    print(f"exact duplicate groups: {len(exact_groups)}")
    print(f"near duplicate pairs: {len(near_pairs)}")


def _font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in [
        "/System/Library/Fonts/SFNS.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
    ]:
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size=size)
            except Exception:
                pass
    return ImageFont.load_default()


def _paste_contain(canvas: Image.Image, image: Image.Image, box: tuple[int, int, int, int]) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    im = image.convert("RGB")
    im.thumbnail((w, h), Image.Resampling.LANCZOS)
    x = x0 + (w - im.width) // 2
    y = y0 + (h - im.height) // 2
    canvas.paste(im, (x, y))


def cmd_sheets(args: argparse.Namespace) -> None:
    catalog = load_json(Path(args.catalog))
    meta = {x["id"]: x for x in load_json(Path(args.meta))}
    cfg = load_config(Path(args.config) if args.config else None)
    cols = args.cols or cfg["sheet_cols"]
    rows = args.rows or cfg["sheet_rows"]
    tile = args.tile or cfg["tile_px"]
    label_h = cfg["label_px"]
    per_sheet = cols * rows
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    font = _font(max(13, label_h - 7))

    by_family: dict[str, list[dict[str, Any]]] = defaultdict(list)
    pre_rejected = []
    for item in catalog:
        m = meta.get(str(item.get("id")))
        if not m:
            pre_rejected.append({"id": item.get("id"), "reason": "missing_metadata"})
            continue
        if m.get("status") == "broken":
            pre_rejected.append({"id": item.get("id"), "reason": "broken"})
            continue
        if m.get("status") == "empty":
            pre_rejected.append({"id": item.get("id"), "reason": "empty"})
            continue
        if m.get("status") == "unavailable":
            pre_rejected.append({"id": item.get("id"), "reason": "unavailable"})
            continue
        rep = Path(m.get("representative", ""))
        if not rep.exists():
            pre_rejected.append({"id": item.get("id"), "reason": "missing_representative"})
            continue
        by_family[str(item.get("family") or "unknown")].append(item)

    manifest = []
    sheet_num = 0
    for family, items in sorted(by_family.items()):
        for start in range(0, len(items), per_sheet):
            chunk = items[start:start + per_sheet]
            sheet_num += 1
            width = cols * tile
            height = rows * (tile + label_h)
            canvas = Image.new("RGB", (width, height), (232, 232, 232))
            draw = ImageDraw.Draw(canvas)
            mapping = []
            for idx, item in enumerate(chunk):
                r, c = divmod(idx, cols)
                x = c * tile
                y = r * (tile + label_h)
                draw.rectangle((x, y, x + tile - 1, y + tile + label_h - 1), outline=(170, 170, 170), width=1)
                rep = Path(meta[item["id"]]["representative"])
                with Image.open(rep) as im:
                    _paste_contain(canvas, im, (x + 4, y + 4, x + tile - 4, y + tile - 4))
                code = f"{idx + 1:02d}"
                draw.rectangle((x, y + tile, x + tile, y + tile + label_h), fill=(250, 250, 250))
                draw.text((x + 5, y + tile + 2), code, fill=(20, 20, 20), font=font)
                mapping.append({
                    "code": code,
                    "id": item.get("id"),
                    "name": item.get("name"),
                    "family": item.get("family"),
                    "collectionId": item.get("collectionId"),
                    "collectionName": item.get("collectionName"),
                    "url": item.get("url"),
                    "representative": str(rep),
                })
            name = f"sheet_{sheet_num:04d}_{slug(family)}.jpg"
            sheet_path = out_dir / name
            canvas.save(sheet_path, "JPEG", quality=90, optimize=True)
            sidecar = out_dir / name.replace(".jpg", ".json")
            save_json(sidecar, mapping)
            manifest.append({
                "sheet_id": f"sheet_{sheet_num:04d}",
                "family": family,
                "expected_category": FAMILY_ALIASES.get(family, family),
                "image": str(sheet_path),
                "sidecar": str(sidecar),
                "count": len(mapping),
            })

    save_json(out_dir / "manifest.json", {"sheets": manifest, "pre_rejected": pre_rejected})
    print(f"sheets: {len(manifest)}")
    print(f"preclassified (broken/empty/unavailable/missing): {len(pre_rejected)}")
    print(f"manifest: {out_dir / 'manifest.json'}")


def _to_data_url(path: Path) -> str:
    mime = mimetypes.guess_type(path.name)[0] or "image/jpeg"
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def _classification_schema(max_items: int) -> dict[str, Any]:
    # Fixed-enough schema for structured output; length equality is checked client-side.
    return {
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "code": {"type": "string"},
                        "description": {"type": "string"},
                        "visual_family": {"type": "string"},
                        "is_meme_or_emote": {"type": "boolean"},
                        "fits_current_collection": {"type": "boolean"},
                        "suggested_category": {"type": "string"},
                        "decision": {"type": "string", "enum": ALLOWED_DECISIONS},
                        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                        "flags": {"type": "array", "items": {"type": "string"}},
                    },
                    "required": [
                        "code", "description", "visual_family", "is_meme_or_emote",
                        "fits_current_collection", "suggested_category", "decision",
                        "confidence", "flags"
                    ],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["items"],
        "additionalProperties": False,
    }


def _prompt(expected: str, mapping: list[dict[str, Any]], categories: list[str]) -> str:
    codes = ", ".join(x["code"] for x in mapping)
    return f"""
You are curating a large internet sticker/emote catalog by VISUAL CONTENT.
Analyze every numbered tile in the contact sheet. There are exactly {len(mapping)} tiles with codes: {codes}.

The catalog currently claims all tiles on this sheet belong to visual family: {expected!r}.
Allowed suggested categories: {', '.join(categories)}.

Important rules:
- Judge the picture itself, not the sticker name or metadata.
- KEEP: visually belongs to the claimed family and is a usable sticker/emote/meme.
- WRONG_COLLECTION: usable meme/emote but visually belongs to a different allowed family.
- REJECT: random unrelated picture, logo/product/photo with no meaningful meme/emote role, obvious junk, or clearly not suitable for this meme sticker catalog.
- BROKEN: tile visibly failed to render or is corrupt/blank due to decoding.
- UNCERTAIN: genuinely ambiguous; prefer this over a confident deletion.
- A meme can contain a real person's face. Do not identify the person. Describe visual appearance generically.
- Do not reject only because text, a human face, an object, or a niche meme is present.
- For Pepe/Peepo: accept ANY recognizable Pepe/Peepo-derived character, stylization or edit.
- Pepe/Peepo is NOT defined by green color. Red, blue, yellow, purple, monochrome, inverted, pixel-art, heavily distorted, squashed, stretched, cropped, recolored, masked, costumed, or object-like Pepe/Peepo variants still belong to Pepe if the characteristic face/body design is recognizable.
- A composite still belongs to Pepe when a recognizable Pepe/Peepo is a meaningful subject, even if it also contains photos, objects, flames, text, other characters, or unusual backgrounds.
- Do not move a sticker out of Pepe merely because the edit is extreme or the character is recolored.
- Cats: accept cats and cat-meme/emote derivatives.
- Doge: accept Doge/Shiba/dog meme/emote derivatives; ordinary random dog photos should be uncertain/reject depending on meme treatment.
- Wojak: accept Wojak/Chad/soyjak/doomer-style derivatives.
- Troll: accept Trollface/rage-comic derivatives.
- Classic: other recognizable internet meme/emote material not better covered above.

Return one result for EVERY code, in the exact same order. Keep descriptions short (roughly 3-12 words).
""".strip()


def _extract_output_text(response: Any) -> str:
    text = getattr(response, "output_text", None)
    if text:
        return text
    # Fallback for raw/dict forms.
    if isinstance(response, dict):
        if response.get("output_text"):
            return response["output_text"]
        for item in response.get("output", []):
            for c in item.get("content", []):
                if c.get("type") == "output_text" and c.get("text"):
                    return c["text"]
    raise RuntimeError("No output_text in API response")


async def _classify_sheet(
    sem: asyncio.Semaphore,
    client: Any,
    sheet: dict[str, Any],
    cfg: dict[str, Any],
    model: str,
) -> dict[str, Any]:
    image_path = Path(sheet["image"])
    mapping = load_json(Path(sheet["sidecar"]))
    prompt = _prompt(sheet["expected_category"], mapping, cfg["categories"])
    schema = _classification_schema(len(mapping))

    async with sem:
        # openai.AsyncOpenAI supports Responses API; data URL avoids needing public hosting.
        response = await client.responses.create(
            model=model,
            input=[{
                "role": "user",
                "content": [
                    {"type": "input_text", "text": prompt},
                    {"type": "input_image", "image_url": _to_data_url(image_path), "detail": "high"},
                ],
            }],
            text={
                "format": {
                    "type": "json_schema",
                    "name": "sticker_sheet_classification",
                    "strict": True,
                    "schema": schema,
                }
            },
        )
    parsed = json.loads(_extract_output_text(response))
    rows = parsed.get("items", [])
    if len(rows) != len(mapping):
        raise ValueError(f"Expected {len(mapping)} results, got {len(rows)}")
    by_code = {x["code"]: x for x in rows}
    enriched = []
    for m in mapping:
        r = by_code.get(m["code"])
        if not r:
            r = {
                "code": m["code"], "description": "missing model result",
                "visual_family": "uncertain", "is_meme_or_emote": False,
                "fits_current_collection": False, "suggested_category": "uncertain",
                "decision": "UNCERTAIN", "confidence": 0.0, "flags": ["missing_model_result"],
            }
        enriched.append({**m, **r})
    return {
        "sheet_id": sheet["sheet_id"],
        "family": sheet["family"],
        "expected_category": sheet["expected_category"],
        "model": model,
        "usage": response.usage.model_dump() if response.usage else None,
        "items": enriched,
    }


async def _classify_all(args: argparse.Namespace) -> None:
    try:
        from openai import AsyncOpenAI
    except ImportError:
        raise SystemExit("Install dependencies first: pip install -r requirements.txt")
    if not os.environ.get("OPENAI_API_KEY"):
        raise SystemExit("OPENAI_API_KEY is not set")

    cfg = load_config(Path(args.config) if args.config else None)
    manifest = load_json(Path(args.manifest))
    sheets = manifest["sheets"]
    if args.limit:
        sheets = sheets[:args.limit]
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    model = args.model or cfg["first_pass_model"]
    sem = asyncio.Semaphore(args.concurrency or cfg["request_concurrency"])
    client = AsyncOpenAI()

    async def run_one(sheet: dict[str, Any]) -> tuple[str, Optional[dict[str, Any]], Optional[str]]:
        out = out_dir / f"{sheet['sheet_id']}.json"
        if out.exists() and not args.force:
            return sheet["sheet_id"], load_json(out), None
        for attempt in range(3):
            try:
                result = await _classify_sheet(sem, client, sheet, cfg, model)
                save_json(out, result)
                return sheet["sheet_id"], result, None
            except Exception as e:
                if attempt == 2:
                    return sheet["sheet_id"], None, f"{type(e).__name__}: {e}"
                await asyncio.sleep(2 ** attempt)
        return sheet["sheet_id"], None, "unknown"

    tasks = [run_one(s) for s in sheets]
    completed = 0
    failures = []
    for fut in asyncio.as_completed(tasks):
        sid, result, err = await fut
        completed += 1
        if err:
            failures.append({"sheet_id": sid, "error": err})
            print(f"[{completed}/{len(tasks)}] {sid}: FAILED: {err}")
        else:
            print(f"[{completed}/{len(tasks)}] {sid}: ok")
    save_json(out_dir / "failures.json", failures)
    print(f"finished; failures={len(failures)}")


def cmd_classify(args: argparse.Namespace) -> None:
    asyncio.run(_classify_all(args))



def cmd_refine_sheets(args: argparse.Namespace) -> None:
    """Build smaller high-resolution sheets only for questionable first-pass items."""
    catalog = load_json(Path(args.catalog))
    catalog_by_id = {str(x.get("id")): x for x in catalog}
    cfg = load_config(Path(args.config) if args.config else None)
    threshold = args.threshold if args.threshold is not None else cfg["confidence_review_threshold"]

    rows = _flatten_results([Path(args.results_dir)], [])
    # Always re-check decisions that could remove or move an item.
    # Low-confidence KEEP is already conservative; only send it to pass 2
    # when confidence is exceptionally low (default 0.65).
    selected_ids = {
        str(x.get("id"))
        for x in rows
        if x.get("decision") in {"WRONG_COLLECTION", "REJECT", "UNCERTAIN"}
        or (x.get("decision") == "KEEP" and float(x.get("confidence") or 0) < threshold)
    }
    selected = [catalog_by_id[i] for i in selected_ids if i in catalog_by_id]
    if not selected:
        print("no items selected for refinement")
        return

    meta = {x["id"]: x for x in load_json(Path(args.meta))}
    cols = args.cols or 4
    rows_n = args.rows or 4
    tile = args.tile or 256
    label_h = 28
    per_sheet = cols * rows_n
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    font = _font(17)

    by_family: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in selected:
        m = meta.get(str(item.get("id")))
        rep = Path((m or {}).get("representative", ""))
        if m and m.get("status") not in {"broken", "empty"} and rep.exists():
            by_family[str(item.get("family") or "unknown")].append(item)

    manifest = []
    sheet_num = 0
    for family, items in sorted(by_family.items()):
        for start in range(0, len(items), per_sheet):
            chunk = items[start:start + per_sheet]
            sheet_num += 1
            width = cols * tile
            height = rows_n * (tile + label_h)
            canvas = Image.new("RGB", (width, height), (232, 232, 232))
            draw = ImageDraw.Draw(canvas)
            mapping = []
            for pos, item in enumerate(chunk):
                r, c = divmod(pos, cols)
                x = c * tile
                y = r * (tile + label_h)
                draw.rectangle((x, y, x + tile - 1, y + tile + label_h - 1), outline=(160,160,160), width=1)
                rep = Path(meta[item["id"]]["representative"])
                with Image.open(rep) as im:
                    _paste_contain(canvas, im, (x + 6, y + 6, x + tile - 6, y + tile - 6))
                code = f"{pos + 1:02d}"
                draw.rectangle((x, y + tile, x + tile, y + tile + label_h), fill=(250,250,250))
                draw.text((x + 7, y + tile + 3), code, fill=(20,20,20), font=font)
                mapping.append({
                    "code": code, "id": item.get("id"), "name": item.get("name"),
                    "family": item.get("family"), "collectionId": item.get("collectionId"),
                    "collectionName": item.get("collectionName"), "url": item.get("url"),
                    "representative": str(rep),
                })
            name = f"sheet_{sheet_num:04d}_{slug(family)}.jpg"
            sheet_path = out_dir / name
            canvas.save(sheet_path, "JPEG", quality=93, optimize=True)
            sidecar = out_dir / name.replace(".jpg", ".json")
            save_json(sidecar, mapping)
            manifest.append({
                "sheet_id": f"sheet_{sheet_num:04d}", "family": family,
                "expected_category": FAMILY_ALIASES.get(family, family),
                "image": str(sheet_path), "sidecar": str(sidecar), "count": len(mapping),
            })
    save_json(out_dir / "manifest.json", {"sheets": manifest, "pre_rejected": []})
    print(f"selected for refinement: {len(selected_ids)}")
    print(f"refinement sheets: {len(manifest)}")
    print(f"manifest: {out_dir / 'manifest.json'}")


def _flatten_results(results_dirs: list[Path], pre_rejected: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # Later directories override earlier ones, so pass2 can replace pass1 decisions.
    by_id: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    for results_dir in results_dirs:
        for p in sorted(results_dir.glob("sheet_*.json")):
            try:
                obj = load_json(p)
                for row in obj.get("items", []):
                    rid = str(row.get("id"))
                    if rid not in by_id:
                        order.append(rid)
                    by_id[rid] = row
            except Exception:
                continue
    for x in pre_rejected:
        rid = str(x["id"])
        if rid not in by_id:
            order.append(rid)
        reason = x["reason"]
        if reason == "broken":
            decision = "BROKEN"
            confidence = 1.0
        elif reason == "empty":
            decision = "REJECT"
            confidence = 1.0
        else:
            # Missing local root/metadata is an ingest problem, not proof that the sticker is junk.
            decision = "UNCERTAIN"
            confidence = 0.0
        by_id[rid] = {
            "id": x["id"], "code": "--", "name": "", "family": "",
            "collectionId": "", "collectionName": "", "url": "", "representative": "",
            "description": reason, "visual_family": reason,
            "is_meme_or_emote": False, "fits_current_collection": False,
            "suggested_category": reason,
            "decision": decision,
            "confidence": confidence, "flags": [reason],
        }
    return [by_id[rid] for rid in order]

def _make_review_html(rows: list[dict[str, Any]], out_path: Path, threshold: float) -> None:
    payload = json.dumps(rows, ensure_ascii=False).replace("</", "<\\/")
    doc = r'''<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sticker Curator Review</title>
<style>
:root{font-family:Inter,system-ui,-apple-system,sans-serif;background:#111;color:#eee} body{margin:0} header{position:sticky;top:0;z-index:5;background:#181818;border-bottom:1px solid #333;padding:12px 16px}.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}button,select,input{background:#252525;color:#eee;border:1px solid #444;border-radius:8px;padding:8px 10px}.stats{margin:8px 0 0;color:#bbb}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;padding:12px}.card{background:#1b1b1b;border:1px solid #333;border-radius:12px;overflow:hidden}.img{height:220px;background:#eee;display:flex;align-items:center;justify-content:center}.img img{max-width:100%;max-height:100%;object-fit:contain}.meta{padding:10px;font-size:13px}.name{font-size:15px;font-weight:700;margin-bottom:5px}.pill{display:inline-block;padding:3px 7px;border-radius:999px;background:#2d2d2d;margin:2px 4px 2px 0}.desc{color:#ccc;margin:7px 0;min-height:32px}.actions{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;margin-top:8px}.actions button{padding:7px 4px}.selected{outline:2px solid #eee}.keep.selected{background:#185b2b}.move.selected{background:#5b4c18}.del.selected{background:#6e2020}.unc.selected{background:#4b376e}.small{font-size:12px;color:#aaa}.hide{display:none!important}
</style></head>
<body><header><div class="bar">
<select id="decision"><option value="ALL">Все решения</option><option>KEEP</option><option>WRONG_COLLECTION</option><option>REJECT</option><option>BROKEN</option><option>UNCERTAIN</option></select>
<select id="family"><option value="ALL">Все family</option></select>
<label><input id="reviewOnly" type="checkbox" checked> только спорные</label>
<input id="search" placeholder="id / name / description">
<button id="export">Скачать решения JSON</button><button id="exportClean">Скачать keep/move IDs</button>
</div><div class="stats" id="stats"></div></header><main class="grid" id="grid"></main>
<script>
const DATA=__PAYLOAD__; const THRESHOLD=__THRESHOLD__;
const decisions={};
for(const x of DATA) decisions[x.id]=x.decision;
const grid=document.getElementById('grid'), family=document.getElementById('family');
[...new Set(DATA.map(x=>x.family).filter(Boolean))].sort().forEach(v=>{let o=document.createElement('option');o.textContent=v;family.appendChild(o)});
function esc(s){return String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}
function imgSrc(x){let p=x.representative||''; if(p){let i=p.lastIndexOf('/'); return '../cache/representatives/'+encodeURIComponent(p.slice(i+1));} return x.url||''}
function isReview(x){return ['WRONG_COLLECTION','REJECT','BROKEN','UNCERTAIN'].includes(decisions[x.id])}
function render(){grid.innerHTML=''; let d=document.getElementById('decision').value,f=family.value,q=document.getElementById('search').value.toLowerCase(),ro=document.getElementById('reviewOnly').checked;let shown=0;
 for(const x of DATA){if(d!=='ALL'&&decisions[x.id]!==d)continue;if(f!=='ALL'&&x.family!==f)continue;if(ro&&d!=='KEEP'&&!isReview(x))continue;let hay=(x.id+' '+(x.name||'')+' '+(x.description||'')).toLowerCase();if(q&&!hay.includes(q))continue;shown++;
 let c=document.createElement('article');c.className='card'; c.innerHTML=`<div class="img">${imgSrc(x)?`<img loading="lazy" src="${esc(imgSrc(x))}">`:''}</div><div class="meta"><div class="name">${esc(x.name||x.id)}</div><span class="pill">${esc(x.family)}</span><span class="pill">AI: ${esc(x.suggested_category)}</span><span class="pill">${Math.round(Number(x.confidence||0)*100)}%</span><div class="small">${esc(x.collectionId)} · ${esc(x.id)}</div><div class="desc">${esc(x.description)}</div><div class="small">flags: ${esc((x.flags||[]).join(', '))}</div><div class="actions"><button class="keep">KEEP</button><button class="move">MOVE</button><button class="del">DELETE</button><button class="unc">UNCERTAIN</button></div></div>`;
 const map={KEEP:'keep',WRONG_COLLECTION:'move',REJECT:'del',BROKEN:'del',UNCERTAIN:'unc'}; const sel=map[decisions[x.id]]; if(sel)c.querySelector('.'+sel).classList.add('selected');
 c.querySelector('.keep').onclick=()=>setD(x.id,'KEEP');c.querySelector('.move').onclick=()=>setD(x.id,'WRONG_COLLECTION');c.querySelector('.del').onclick=()=>setD(x.id,'REJECT');c.querySelector('.unc').onclick=()=>setD(x.id,'UNCERTAIN');grid.appendChild(c)}
 document.getElementById('stats').textContent=`Показано ${shown} / ${DATA.length}. KEEP ${count('KEEP')}, MOVE ${count('WRONG_COLLECTION')}, REJECT ${count('REJECT')}, BROKEN ${count('BROKEN')}, UNCERTAIN ${count('UNCERTAIN')}`}
function count(v){return Object.values(decisions).filter(x=>x===v).length}function setD(id,v){decisions[id]=v;render()}
for(const id of ['decision','family','reviewOnly','search']) document.getElementById(id).addEventListener(id==='search'?'input':'change',render);
function dl(name,obj){let b=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)}
document.getElementById('export').onclick=()=>dl('review-decisions.json',decisions);
document.getElementById('exportClean').onclick=()=>dl('accepted-ids.json',{keep:Object.keys(decisions).filter(k=>decisions[k]==='KEEP'),move:Object.keys(decisions).filter(k=>decisions[k]==='WRONG_COLLECTION')});
render();</script></body></html>'''
    doc = doc.replace("__PAYLOAD__", payload).replace("__THRESHOLD__", str(threshold))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(doc, encoding="utf-8")


def cmd_review(args: argparse.Namespace) -> None:
    cfg = load_config(Path(args.config) if args.config else None)
    manifest = load_json(Path(args.manifest))
    rows = _flatten_results([Path(x) for x in args.results_dir], manifest.get("pre_rejected", []))
    out = Path(args.out)
    _make_review_html(rows, out, cfg["confidence_review_threshold"])
    save_json(out.with_suffix(".json"), rows)
    print(f"rows: {len(rows)}")
    print(f"review: {out}")


def cmd_apply(args: argparse.Namespace) -> None:
    catalog = load_json(Path(args.catalog))
    decisions = load_json(Path(args.decisions))
    if isinstance(decisions, list):
        decisions = {x["id"]: x.get("decision") for x in decisions}
    keep = []
    rejected = []
    for item in catalog:
        d = decisions.get(item.get("id"), "KEEP")
        if d in {"KEEP", "WRONG_COLLECTION", "UNCERTAIN"}:
            keep.append(item)
        else:
            rejected.append({**item, "reviewDecision": d})
    save_json(Path(args.out), keep)
    save_json(Path(args.rejected), rejected)
    print(f"kept: {len(keep)}; rejected: {len(rejected)}")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Visual sticker catalog curator")
    sub = p.add_subparsers(dest="cmd", required=True)

    q = sub.add_parser("inspect", help="inspect catalog structure")
    q.add_argument("--catalog", default="catalog.json")
    q.add_argument("--out", default="catalog_report.json")
    q.set_defaults(func=cmd_inspect)

    q = sub.add_parser("download", help="download and validate all sticker images")
    q.add_argument("--catalog", default="catalog.json")
    q.add_argument("--cache", default="cache")
    q.add_argument("--out", default="image_meta.json")
    q.add_argument("--asset-root", help="project root for relative /assets/... URLs")
    q.add_argument("--config", default="config.json")
    q.add_argument("--concurrency", type=int)
    q.add_argument("--timeout", type=float, default=20.0)
    q.add_argument("--limit", type=int)
    q.set_defaults(func=cmd_download)

    q = sub.add_parser("dedupe", help="find exact and conservative near duplicates")
    q.add_argument("--meta", default="image_meta.json")
    q.add_argument("--out", default="duplicates.json")
    q.add_argument("--config", default="config.json")
    q.add_argument("--phash-distance", type=int)
    q.set_defaults(func=cmd_dedupe)

    q = sub.add_parser("sheets", help="build numbered contact sheets")
    q.add_argument("--catalog", default="catalog.json")
    q.add_argument("--meta", default="image_meta.json")
    q.add_argument("--out-dir", default="sheets")
    q.add_argument("--config", default="config.json")
    q.add_argument("--cols", type=int)
    q.add_argument("--rows", type=int)
    q.add_argument("--tile", type=int)
    q.set_defaults(func=cmd_sheets)

    q = sub.add_parser("refine-sheets", help="build smaller sheets for questionable first-pass items")
    q.add_argument("--catalog", default="catalog.json")
    q.add_argument("--meta", default="image_meta.json")
    q.add_argument("--results-dir", default="results/pass1")
    q.add_argument("--out-dir", default="sheets_refine")
    q.add_argument("--config", default="config.json")
    q.add_argument("--threshold", type=float)
    q.add_argument("--cols", type=int)
    q.add_argument("--rows", type=int)
    q.add_argument("--tile", type=int)
    q.set_defaults(func=cmd_refine_sheets)

    q = sub.add_parser("classify", help="classify contact sheets with a vision model")
    q.add_argument("--manifest", default="sheets/manifest.json")
    q.add_argument("--out-dir", default="results/pass1")
    q.add_argument("--config", default="config.json")
    q.add_argument("--model")
    q.add_argument("--concurrency", type=int)
    q.add_argument("--limit", type=int)
    q.add_argument("--force", action="store_true")
    q.set_defaults(func=cmd_classify)

    q = sub.add_parser("review", help="build a local static review UI")
    q.add_argument("--manifest", default="sheets/manifest.json")
    q.add_argument("--results-dir", nargs="+", default=["results/pass1"], help="one or more result dirs; later dirs override earlier")
    q.add_argument("--out", default="review/index.html")
    q.add_argument("--config", default="config.json")
    q.set_defaults(func=cmd_review)

    q = sub.add_parser("apply", help="apply exported review decisions to catalog")
    q.add_argument("--catalog", default="catalog.json")
    q.add_argument("--decisions", required=True)
    q.add_argument("--out", default="catalog.cleaned.json")
    q.add_argument("--rejected", default="catalog.rejected.json")
    q.set_defaults(func=cmd_apply)
    return p


def main() -> None:
    p = build_parser()
    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
