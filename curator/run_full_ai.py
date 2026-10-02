"""Resume the visual audit; never modify or publish the website catalog."""
import argparse
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from sticker_curator import load_json, save_json

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)


def status(stage, **details):
    save_json(ROOT / "results/full_status.json", {
        "stage": stage, "updated_at": datetime.now(timezone.utc).isoformat(),
        "pid": os.getpid(), **details,
    })
    print(stage, details, flush=True)


def run(*args):
    subprocess.run([sys.executable, "-u", "sticker_curator.py", *args], check=True)


def classify(manifest, output, model=None, limit=None):
    args = ["classify", "--manifest", manifest, "--out-dir", output]
    if model:
        args += ["--model", model]
    if limit:
        args += ["--limit", str(limit)]
    run(*args)
    failures = load_json(Path(output) / "failures.json")
    if failures:
        raise RuntimeError(f"{len(failures)} failed sheets; saved in {output}/failures.json")


def ensure_api_key():
    if not os.environ.get("OPENAI_API_KEY"):
        # Repository copies never read credentials from a user's shell history.
        raise RuntimeError("Set OPENAI_API_KEY in the process environment before running a paid audit")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--resume-pass2", action="store_true")
    args = parser.parse_args()
    ensure_api_key()

    if args.resume_pass2:
        # Keep the existing sheet mappings stable when resuming cached results.
        cfg = load_json(Path("config.json"))
        refinement = load_json(Path("sheets_refine/manifest.json"))
        if args.probe:
            pending = [sheet for sheet in refinement["sheets"]
                       if not (Path("results/pass2") / f"{sheet['sheet_id']}.json").exists()]
            save_json(Path("results/pass2_probe_manifest.json"), {"sheets": pending[:1], "pre_rejected": []})
            status("probe_pass2", model=cfg["second_pass_model"], pending_sheets=len(pending))
            classify("results/pass2_probe_manifest.json", "results/pass2", model=cfg["second_pass_model"])
            status("probe_pass2_ok", model=cfg["second_pass_model"])
            return
        status("pass2", sheets=len(refinement["sheets"]),
               request_concurrency=cfg["request_concurrency"], model=cfg["second_pass_model"])
        classify("sheets_refine/manifest.json", "results/pass2", model=cfg["second_pass_model"])
        status("review")
        run("review", "--results-dir", "results/pass1", "results/pass2")
        status("complete", reviewed_images=len(load_json(Path("review/index.json"))))
        return

    manifest = load_json(Path("sheets/manifest.json"))
    pilot = load_json(Path("results/pilot_v3/sheet_0001.json"))
    pilot_ids = [row["id"] for row in pilot["items"]]
    for sheet in manifest["sheets"]:
        mapping = load_json(Path(sheet["sidecar"]))
        if [row["id"] for row in mapping] == pilot_ids:
            out = Path("results/pass1") / f"{sheet['sheet_id']}.json"
            if not out.exists():
                save_json(out, {**pilot, "sheet_id": sheet["sheet_id"], "reused_from": "pilot_v3"})
    refined = load_json(Path("results/pilot_refine/sheet_0001.json"))
    save_json(Path("results/pass2/sheet_pilot_refine.json"), refined)

    if args.probe:
        status("probe")
        classify("sheets/manifest.json", "results/pass1", limit=1)
        status("probe_ok", reused_images=len(pilot_ids))
        return

    status("pass1", sheets=len(manifest["sheets"]), reused_images=len(pilot_ids),
           request_concurrency=load_json(Path("config.json"))["request_concurrency"])
    classify("sheets/manifest.json", "results/pass1")
    status("prepare_refinement")
    refined_ids = {row["id"] for row in refined["items"]}
    catalog = load_json(Path("catalog.json"))
    save_json(Path("catalog.refine-pending.json"), [row for row in catalog if row["id"] not in refined_ids])
    run("refine-sheets", "--catalog", "catalog.refine-pending.json")
    refine_manifest = Path("sheets_refine/manifest.json")
    if refine_manifest.exists():
        cfg = load_json(Path("config.json"))
        status("pass2", sheets=len(load_json(refine_manifest)["sheets"]))
        classify(str(refine_manifest), "results/pass2", model=cfg["second_pass_model"])
    status("review")
    run("review", "--results-dir", "results/pass1", "results/pass2")
    status("complete", reviewed_images=len(load_json(Path("review/index.json"))))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        status("failed", error=f"{type(exc).__name__}: {exc}")
        raise SystemExit(1)
