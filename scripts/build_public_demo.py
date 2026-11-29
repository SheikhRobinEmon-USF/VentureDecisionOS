"""Build the public static demo and refuse to ship it if any secret pattern or backend URL leaks.

uv run --project apps/api python scripts/build_public_demo.py [--base-path /VentureDecisionOS]
"""

import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
env = {**os.environ, "NEXT_PUBLIC_APP_MODE": "demo", "NEXT_TELEMETRY_DISABLED": "1", "NEXT_PUBLIC_API_BASE_URL": ""}
if "--base-path" in sys.argv:
    env["NEXT_PUBLIC_BASE_PATH"] = sys.argv[sys.argv.index("--base-path") + 1]
subprocess.run(["pnpm", "--filter", "web", "build"], cwd=ROOT, env=env, check=True)
out = ROOT / "apps/web/out"
rc = subprocess.run([sys.executable, str(ROOT / "scripts/check_no_secrets.py"), str(out)], check=False).returncode
leaks = [
    str(p)
    for p in out.rglob("*.js")
    if re.search(r"127\.0\.0\.1:8000|localhost:8000|host\.docker\.internal", p.read_text(errors="ignore"))
]
if leaks:
    print("backend URL found in demo bundle:", leaks[:5])
sys.exit(1 if rc or leaks else 0)
