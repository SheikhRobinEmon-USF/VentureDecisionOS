"""Fetch a real World Bank snapshot for the seeded US/BD ventures and pin it in packages/fixtures.

Run: uv run --project apps/api python scripts/fetch_worldbank_snapshot.py
The pinned file keeps the raw API responses so the digest can be re-verified offline.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api/src"))

from venture_os.providers.worldbank import fetch_indicators  # noqa: E402

snap = fetch_indicators(["US", "BD"])
snap["snapshot_id"] = "snap-wdi-" + snap["raw_sha256"][:12]
out = ROOT / "packages/fixtures/sources/worldbank_wdi_us_bd.json"
out.write_text(json.dumps(snap, indent=1, sort_keys=True) + "\n")
print(f"wrote {out} with {len(snap['observations'])} observations, failures={snap['failures']}")
