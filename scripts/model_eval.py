"""Run the synthetic review evaluation set.

  uv run --project apps/api python scripts/model_eval.py                 # fixture audit checks
  uv run --project apps/api python scripts/model_eval.py --ollama qwen3:4b  # live local model, engineering metrics only
  uv run --project apps/api python scripts/model_eval.py --freeze         # rewrite tests/fixtures/eval_bundles.json
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api/src"))

from venture_os.config import get_settings  # noqa: E402
from venture_os.providers.llm import OllamaProvider  # noqa: E402
from venture_os.services.model_eval import build_cases, run_suite  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--ollama", help="installed Ollama model to evaluate")
ap.add_argument("--freeze", action="store_true")
ap.add_argument("--out", default=str(ROOT / "docs/model_eval_report.json"))
a = ap.parse_args()
if a.freeze:
    (ROOT / "tests/fixtures/eval_bundles.json").write_text(json.dumps(build_cases(), indent=1) + "\n")
    print("froze", len(build_cases()), "cases")
    sys.exit(0)
provider = OllamaProvider(get_settings(), a.ollama) if a.ollama else None
report = run_suite(provider)
Path(a.out).write_text(json.dumps(report, indent=1) + "\n")
summary = {k: v for k, v in report.items() if k != "results"}
print(json.dumps(summary, indent=1))
if provider is None and report["failures"]:
    sys.exit(1)
