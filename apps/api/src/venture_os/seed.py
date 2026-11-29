from __future__ import annotations

import json
from pathlib import Path
from typing import Any

SEED_PATH = Path(__file__).resolve().parents[4] / "packages/fixtures/seed/ventures.json"


def load_seed(path: Path | None = None) -> dict[str, Any]:
    return json.loads((path or SEED_PATH).read_text())
