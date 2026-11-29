import json
from pathlib import Path

from venture_os.services.model_eval import build_cases, run_suite

FROZEN = Path(__file__).resolve().parents[3] / "tests/fixtures/eval_bundles.json"


def test_eval_set_is_frozen_and_large_enough():
    cases = build_cases()
    assert len(cases) >= 20
    assert {c["geography"] for c in cases} == {"US", "BD"}
    assert json.loads(FROZEN.read_text()) == cases, (
        "eval set changed; re-freeze deliberately with scripts/model_eval.py --freeze"
    )


def test_fixture_suite_catches_every_scripted_failure_mode():
    report = run_suite()
    assert report["failures"] == {}
    assert report["passed"] == report["cases"]
    assert "Not a measure of real-market" in report["disclaimer"]
