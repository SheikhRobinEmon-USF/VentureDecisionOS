"""Re-verify pinned seed provenance offline, and optionally against the live World Bank API.

  uv run --project apps/api python scripts/verify_fixture_sources.py [--live]

Offline: the raw API responses stored in the snapshot hash to the recorded digest, every evidence excerpt
appears in the snapshot text, and every claim's state is reproduced by the verifier.
Live: re-fetches the same indicators and reports differences (new vintages are expected over time; they
are reported, not silently merged).
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api/src"))

from venture_os.services.canonical import sha256_hex
from venture_os.services.evidence import verify_claim

snap = json.loads((ROOT / "packages/fixtures/sources/worldbank_wdi_us_bd.json").read_text())
seed = json.loads((ROOT / "packages/fixtures/seed/ventures.json").read_text())
problems = []
raw = json.dumps(snap["raw"], sort_keys=True, separators=(",", ":"))
if sha256_hex(raw) != snap["raw_sha256"]:
    problems.append("raw API responses do not match raw_sha256")
if sha256_hex(snap["text"]) != snap["text_sha256"]:
    problems.append("snapshot text does not match text_sha256")
for e in seed["evidence"]:
    if e["excerpt"] not in snap["text"]:
        problems.append(f"evidence {e['id']} excerpt not in snapshot")
seed_snap = seed["snapshots"][0]
for v in seed["ventures"]:
    for c in v["claims"]:
        if c["kind"] in ("OFFICIAL_STATISTIC",) and c.get("snapshot_id"):
            r = verify_claim(c, seed_snap)
            if r["state"] != c["state"]:
                problems.append(f"{c['id']}: stored state {c['state']} but verifier says {r['state']}")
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
