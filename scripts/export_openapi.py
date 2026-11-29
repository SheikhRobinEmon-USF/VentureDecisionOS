"""Write the FastAPI OpenAPI schema to packages/contracts/openapi.json (checked in CI)."""

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api/src"))
os.environ.setdefault("RUN_WORKER_IN_PROCESS", "false")

from venture_os.main import app  # noqa: E402

out = ROOT / "packages/contracts/openapi.json"
spec = json.dumps(app.openapi(), indent=1, sort_keys=True) + "\n"
if "--check" in sys.argv:
    if out.read_text() != spec:
        sys.exit("packages/contracts/openapi.json is stale: run scripts/export_openapi.py")
    print("openapi.json up to date")
else:
    out.write_text(spec)
    print("wrote", out)
