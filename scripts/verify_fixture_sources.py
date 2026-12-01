"""Re-verify pinned seed provenance offline, and optionally against the live World Bank API.

  uv run --project apps/api python scripts/verify_fixture_sources.py [--live]

Offline: check pinned snapshot digests, curated vendor source records, evidence excerpts and claim states.
Live: re-fetches the same indicators and reports differences (new vintages are expected over time; they
are reported, not silently merged).
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api/src"))

from venture_os.services.canonical import content_hash, sha256_hex
from venture_os.services.evidence import verify_claim

snap = json.loads((ROOT / "packages/fixtures/sources/worldbank_wdi_us_bd.json").read_text())
seed = json.loads((ROOT / "packages/fixtures/seed/ventures.json").read_text())
vendors = json.loads((ROOT / "packages/fixtures/sources/clinicflow_vendors.json").read_text())
snapshots = {s["id"]: s for s in seed["snapshots"]}
problems = []
raw = json.dumps(snap["raw"], sort_keys=True, separators=(",", ":"))
if sha256_hex(raw) != snap["raw_sha256"]:
    problems.append("raw API responses do not match raw_sha256")
if sha256_hex(snap["text"]) != snap["text_sha256"]:
    problems.append("snapshot text does not match text_sha256")
for e in seed["evidence"]:
    snapshot = snapshots.get(e["snapshot_id"])
    if not snapshot or e["excerpt"] not in snapshot["text"]:
        problems.append(f"evidence {e['id']} excerpt not in snapshot")
vendor_sources = {v["source_id"]: v for v in vendors}
for v in vendors:
    record = {k: val for k, val in v.items() if k != "record_sha256"}
    if content_hash(record) != v["record_sha256"]:
        problems.append(f"{v['id']}: provenance record digest mismatch")
    if v["snapshot_id"]:
        snapshot = snapshots.get(v["snapshot_id"])
        if not snapshot or sha256_hex(snapshot["text"]) != v["text_sha256"]:
            problems.append(f"{v['id']}: vendor snapshot missing or text digest mismatch")
    elif any(v[k] for k in ("excerpt", "text", "raw_sha256", "text_sha256")):
        problems.append(f"{v['id']}: snapshot material recorded for an uncaptured page")
for v in seed["ventures"]:
    for c in v["claims"]:
        snapshot = snapshots.get(c.get("snapshot_id"))
        if c.get("label") == "VENDOR_DOCUMENTED":
            vendor = vendor_sources.get(next(iter(c["source_ids"]), None))
            if v["id"] != "clinicflow" or not vendor:
                problems.append(f"{c['id']}: missing ClinicFlow vendor record")
                continue
            if not c.get("snapshot_id"):
                if c["evidence_ids"] or c.get("quote") or c.get("snapshot_hash"):
                    problems.append(f"{c['id']}: evidence recorded without a retained snapshot")
                snapshot = {"status": vendor["status"], "text": ""}
        elif c["kind"] != "OFFICIAL_STATISTIC" or not c.get("snapshot_id"):
            continue
        state = verify_claim(c, snapshot)["state"]
        if state != c["state"]:
            problems.append(f"{c['id']}: stored state {c['state']} but verifier says {state}")
print(f"offline checks: {len(problems)} problem(s)")
for p in problems:
    print(" -", p)
if "--live" in sys.argv:
    from venture_os.providers.worldbank import fetch_indicators

    live = fetch_indicators(["US", "BD"])
    old = {(o["indicator"], o["country"]): (o["period"], o["value"]) for o in snap["observations"]}
    for o in live["observations"]:
        k = (o["indicator"], o["country"])
        if old.get(k) != (o["period"], o["value"]):
            print(f" live difference {k}: pinned {old.get(k)} vs live {(o['period'], o['value'])}")
    print("live check complete; pinned data is not modified")
sys.exit(1 if problems else 0)
