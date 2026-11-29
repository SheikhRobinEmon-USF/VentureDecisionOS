# Model evaluation

> Synthetic engineering evaluation. Not a measure of real-market or business forecasting accuracy.

`services/model_eval.py` builds a frozen set of 20 clearly synthetic evidence bundles (`tests/fixtures/eval_bundles.json`), alternating US and BD, covering: hallucinated citation, unknown claim, malformed JSON, prompt injection inside source text, unsupported pricing, stale PPP-style data, same-metric contradiction, missing data, correct linking, and invalid verdict labels.

## Fixture run (CI)
Each case scripts one reviewer failure. The pipeline must catch it.

```bash
uv run --project apps/api python scripts/model_eval.py
```

Result on 2026-11-29: **20 of 20 cases passed** (all invented citations, unknown claims and injection-driven verdicts rejected; malformed and invalid outputs retried then marked unavailable; contradictions detected).

## Live run (local, optional)

```bash
uv run --project apps/api python scripts/model_eval.py --ollama qwen3:4b
```

Reports engineering metrics only: schema-valid rate, citations rejected, injection cases with rejected verdicts, median latency. **Not yet run**: Ollama was not reachable in the build environment. Run it on your machine and commit the report as `docs/model_eval_report.json` if you want it recorded.

## Forecast scoring
`brier_score` and `log_loss` exist for engineering checks on a labeled synthetic fixture (`test_brier_log_loss_engineering_fixture`). They are not reported as forecasting performance, and `CALIBRATED` labels stay disabled.
