from __future__ import annotations

import json
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import select

from ...config import get_settings
from ...db import schema as t
from ...db import store
from ...db.session import get_engine
from ...providers import worldbank
from ...providers.llm import HostedProvider, OllamaProvider, ProviderOutputInvalid, ProviderUnavailable
from ...schemas import api as s
from ...schemas.review import IdeaSuggestions
from ...services import export as export_svc
from ...services.canonical import content_hash
from ...services.concentration import ConcentrationError, analyze_concentration
from ...services.dossier import evaluate_venture
from ...services.economics import ScenarioError, assumption_breakpoints, run_scenario
from ...services.evidence_freshness import decision_freshness_history
from ...services.forecasts import LedgerError
from ...services.research_budget import BudgetError, build_context, plan_research_budget
from ...services.review_runner import run_round
from ...services.validation_dependencies import DependencyError, PrerequisiteUnmet, plan_dependencies
from ...workers import research_worker as worker

router = APIRouter(prefix="/api/v1")


def _engine():
    return get_engine()


def _404(exc: Exception) -> HTTPException:
    return HTTPException(404, detail={"code": "NOT_FOUND", "message": f"not found: {exc}"})


def _venture(vid: str) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.load_venture(conn, vid)
        except store.NotFound as exc:
            raise _404(exc) from exc


@router.get("/capabilities")
def capabilities() -> dict[str, Any]:
    st = get_settings()
    market = OllamaProvider(st, st.ollama_market_model).availability()
    skeptic = OllamaProvider(st, st.ollama_skeptic_model).availability()
    hosted = HostedProvider(st).availability()
    families = {x["family"] for x in (market, skeptic, hosted) if x.get("available")}
    return {
        "mode": st.app_mode,
        "ollama": {
            "base_url": st.ollama_base_url,
            "market": {"model": st.ollama_market_model or None, **market},
            "skeptic": {"model": st.ollama_skeptic_model or None, **skeptic},
        },
        "hosted": {
            "provider": st.hosted_model_provider,
            "enabled": st.hosted_model_enabled,
            "model": st.hosted_model_name or None,
            "key_configured": bool(st.openrouter_api_key),
            **{k: v for k, v in hosted.items() if k != "key"},
        },
        "independent_families_available": len(families),
        "source_adapters": [
            {"id": "worldbank-indicators-v2", "available": True, "key_required": False},
            {
                "id": "fred",
                "available": bool(st.fred_api_key),
                "key_required": True,
                "note": "optional; not used by seed flows",
            },
            {"id": "url-ingestion", "available": True, "allowlist": st.allowed_domains},
            {"id": "open-web-search", "available": False, "note": "no authorized search connector configured"},
        ],
    }


# ---------------------------------------------------------------- ventures
@router.get("/ventures")
def list_ventures() -> list[dict[str, Any]]:
    with _engine().begin() as conn:
        return store.list_ventures(conn)


@router.post("/ventures", status_code=201)
def create_venture(body: s.VentureCreate) -> dict[str, Any]:
    payload = body.model_dump()
    payload["primary_country"] = payload.get("primary_country") or payload["countries"][0]
    payload["budget"] = payload.get("budget") or {"amount": "0", "currency": "USD"}
    with _engine().begin() as conn:
        vid = store.create_venture(conn, payload)
        store.propose_claim(
            conn,
            vid,
            {
                "text": f"Initial hypothesis: {body.problem or body.idea}",
                "kind": "HYPOTHESIS",
                "material": True,
                "critical": True,
                "weight": 3,
                "geography": payload["primary_country"],
                "label": "HYPOTHESIS",
            },
            actor="user",
        )
        return store.load_venture(conn, vid)


@router.get("/ventures/{vid}")
def get_venture(vid: str) -> dict[str, Any]:
    return _venture(vid)


@router.patch("/ventures/{vid}")
def patch_venture(vid: str, body: s.VenturePatch) -> dict[str, Any]:
    patch = body.model_dump(exclude_unset=True)
    expected = patch.pop("expected_revision", None)
    with _engine().begin() as conn:
        try:
            store.update_venture(conn, vid, patch, expected)
        except store.NotFound as exc:
            raise _404(exc) from exc
        except store.Conflict as exc:
            raise HTTPException(409, detail={"code": "REVISION_CONFLICT", "message": str(exc)}) from exc
        return store.load_venture(conn, vid)


@router.delete("/ventures/{vid}", status_code=204)
def delete_venture(vid: str) -> Response:
    with _engine().begin() as conn:
        try:
            store.delete_venture(conn, vid)
        except store.NotFound as exc:
            raise _404(exc) from exc
    return Response(status_code=204)


def _evaluate_today(venture: dict[str, Any], include_history: bool = False) -> dict[str, Any]:
    today = datetime.now(UTC).date()
    ids = sorted({id_ for c in venture["claims"] for id_ in c.get("evidence_ids") or []})
    with _engine().begin() as conn:
        evidence = store.evidence_capture_dates(conn, ids)
        history = store.decision_freshness_inputs(conn, venture["id"]) if include_history else []
    result = evaluate_venture(venture, as_of_year=today.year, as_of_day=today, evidence=evidence)
    if include_history:
        result["decision_freshness_history"] = decision_freshness_history(history, today.isoformat())
    return result


@router.get("/ventures/{vid}/evaluation")
def evaluation(vid: str) -> dict[str, Any]:
    return _evaluate_today(_venture(vid), include_history=True)


# ---------------------------------------------------------------- evidence
@router.get("/evidence")
def list_evidence() -> list[dict[str, Any]]:
    with _engine().begin() as conn:
        return store.all_evidence(conn)


@router.get("/snapshots/{snapshot_id}")
def get_snapshot(snapshot_id: str) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.get_snapshot(conn, snapshot_id)
        except store.NotFound as exc:
            raise _404(exc) from exc


@router.post("/ventures/{vid}/claims", status_code=201)
def propose_claim(vid: str, body: s.ClaimProposal) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.propose_claim(conn, vid, body.model_dump())
        except store.NotFound as exc:
            raise _404(exc) from exc


# ---------------------------------------------------------------- research jobs
@router.post("/research-runs", status_code=202)
def create_research_run(body: s.ResearchRunCreate, response: Response) -> dict[str, Any]:
    payload = body.model_dump(exclude={"venture_id"})
    try:
        run, created = worker.enqueue(_engine(), body.venture_id, payload)
    except store.NotFound as exc:
        raise _404(exc) from exc
    if not created:
        response.status_code = 200
    return {**worker.serialize(run), "deduplicated": not created}


@router.get("/research-runs/{run_id}")
def get_research_run(run_id: str) -> dict[str, Any]:
    try:
        return worker.get_run(_engine(), run_id)
    except store.NotFound as exc:
        raise _404(exc) from exc


@router.post("/research-runs/{run_id}/cancel")
def cancel_research_run(run_id: str) -> dict[str, Any]:
    try:
        return worker.request_cancel(_engine(), run_id)
    except store.NotFound as exc:
        raise _404(exc) from exc


# ---------------------------------------------------------------- economics
@router.get("/economics/indicators")
def indicators(countries: str = Query("US,BD")) -> dict[str, Any]:
    wanted = [c for c in countries.split(",") if c in worldbank.ISO3]
    with _engine().begin() as conn:
        rows = (
            conn.execute(
                select(t.economic_observations, t.source_snapshots.c.retrieved_at)
                .join(t.source_snapshots, t.source_snapshots.c.id == t.economic_observations.c.snapshot_id)
                .where(t.economic_observations.c.country.in_(wanted))
                .order_by(
                    t.economic_observations.c.indicator,
                    t.economic_observations.c.country,
                    t.source_snapshots.c.retrieved_at,
                )
            )
            .mappings()
            .all()
        )
        ev = {e["id"]: e for e in store.all_evidence(conn)}
    latest: dict[tuple[str, str], dict[str, Any]] = {}
    for r in rows:
        latest[(r["indicator"], r["country"])] = {
            **ev.get(r["evidence_id"], {}),
            "retrieved_at": r["retrieved_at"].isoformat(),
        }
    return {
        "countries": wanted,
        "observations": list(latest.values()),
        "note": "Indicators without data are omitted.",
    }


@router.post("/economics/compute")
def compute(body: dict[str, Any], include_breakpoints: bool = False) -> dict[str, Any]:
    try:
        result = run_scenario(body)
        if include_breakpoints:
            result["assumption_breakpoints"] = assumption_breakpoints(body)
        return result
    except ScenarioError as exc:
        raise HTTPException(422, detail={"code": "INVALID_SCENARIO", "message": str(exc)}) from exc


@router.post("/ventures/{vid}/scenarios", status_code=201)
def save_scenario(vid: str, body: s.ScenarioCreate) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.add_scenario(conn, vid, body.name, body.inputs, body.parent_id)
        except store.NotFound as exc:
            raise _404(exc) from exc
        except ScenarioError as exc:
            raise HTTPException(422, detail={"code": "INVALID_SCENARIO", "message": str(exc)}) from exc


# ---------------------------------------------------------------- review
@router.post("/ventures/{vid}/review-rounds", status_code=201)
def start_review(vid: str) -> dict[str, Any]:
    st = get_settings()
    venture = _venture(vid)
    prior = venture["review_rounds"]
    real_prior = [r for r in prior if r.get("fixture_kind") in ("RECORDED", "FIXTURE_RUN", "NO_REVIEWERS")]
    from ...services.dossier import evaluate_round

    prior_metrics = evaluate_round(real_prior[-1])["metrics"] if real_prior else None
    providers = {
        "market": OllamaProvider(st, st.ollama_market_model) if st.ollama_market_model else None,
        "finance": HostedProvider(st) if st.hosted_model_enabled else None,
        "skeptic": OllamaProvider(st, st.ollama_skeptic_model) if st.ollama_skeptic_model else None,
    }
    reasons = {
        "market": "OLLAMA_MARKET_MODEL is not set",
        "finance": "hosted reviewer disabled; enable HOSTED_MODEL_ENABLED with a key to add a second model family",
        "skeptic": "OLLAMA_SKEPTIC_MODEL is not set",
    }
    with _engine().begin() as conn:
        evidence = store.all_evidence(conn)
    round_ = run_round(
        venture, evidence, providers, reasons, real_prior, prior_metrics, store.new_id("rr"), store.now_iso()
    )
    round_["round"] = len(real_prior) + 1
    with _engine().begin() as conn:
        store.insert_review_round(conn, round_)
    return {"round": round_, "evaluation": evaluate_round(round_)}


# ---------------------------------------------------------------- validation and forecasts
@router.post("/ventures/{vid}/experiments", status_code=201)
def create_experiment(vid: str, body: s.ExperimentCreate) -> dict[str, Any]:
    if body.status == "PLANNED" and not body.success_gate:
        raise HTTPException(
            422, detail={"code": "GATE_REQUIRED", "message": "a PLANNED experiment needs a success gate"}
        )
    with _engine().begin() as conn:
        try:
            return store.add_experiment(conn, vid, {**body.model_dump(), "label": "USER_ENTERED"})
        except store.NotFound as exc:
            raise _404(exc) from exc
        except DependencyError as exc:
            raise HTTPException(422, detail={"code": "INVALID_DEPENDENCY", "message": str(exc)}) from exc


@router.patch("/ventures/{vid}/experiments/{eid}")
def patch_experiment(vid: str, eid: str, body: s.ExperimentPatch) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.update_experiment(conn, vid, eid, body.model_dump(exclude_unset=True))
        except store.NotFound as exc:
            raise _404(exc) from exc
        except DependencyError as exc:
            raise HTTPException(422, detail={"code": "INVALID_DEPENDENCY", "message": str(exc)}) from exc
        except PrerequisiteUnmet as exc:
            raise HTTPException(
                409, detail={"code": "PREREQUISITE_UNMET", "message": str(exc), "unmet": exc.unmet}
            ) from exc
        except ValueError as exc:
            raise HTTPException(422, detail={"code": "INVALID_EXPERIMENT", "message": str(exc)}) from exc


@router.get("/ventures/{vid}/validation-plan")
def validation_plan(vid: str) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            store.load_venture_exists(conn, vid)
        except store.NotFound as exc:
            raise _404(exc) from exc
        experiments = store.venture_experiments(conn, vid)
    try:
        return plan_dependencies(experiments)
    except DependencyError as exc:  # stored graphs are validated on write; this guards legacy rows
        raise HTTPException(422, detail={"code": "INVALID_DEPENDENCY", "message": str(exc)}) from exc


@router.post("/ventures/{vid}/forecast-events", status_code=201)
def create_event(vid: str, body: s.ForecastEventCreate) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.create_event(conn, vid, body.model_dump())
        except store.NotFound as exc:
            raise _404(exc) from exc
        except ValueError as exc:
            raise HTTPException(422, detail={"code": "INVALID_EVENT", "message": str(exc)}) from exc


@router.post("/forecast-events/{event_id}/versions", status_code=201)
def lock_forecast(event_id: str, body: s.ForecastLock) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.lock_forecast(conn, event_id, body.model_dump())
        except store.NotFound as exc:
            raise _404(exc) from exc
        except LedgerError as exc:
            raise HTTPException(422, detail={"code": "LEDGER_RULE", "message": str(exc)}) from exc


def _immutable() -> HTTPException:
    return HTTPException(
        409,
        detail={
            "code": "IMMUTABLE_FORECAST",
            "message": "Locked forecast versions are append-only. Lock a successor version instead.",
        },
    )


@router.put("/forecast-events/{event_id}/versions/{version_hash}", status_code=409)
def replace_forecast_version(event_id: str, version_hash: str) -> None:
    raise _immutable()


@router.patch("/forecast-events/{event_id}/versions/{version_hash}", status_code=409)
def patch_forecast_version(event_id: str, version_hash: str) -> None:
    raise _immutable()


@router.delete("/forecast-events/{event_id}/versions/{version_hash}", status_code=409)
def delete_forecast_version(event_id: str, version_hash: str) -> None:
    raise _immutable()


@router.post("/forecast-events/{event_id}/outcomes", status_code=201)
def record_outcome(event_id: str, body: s.OutcomeCreate) -> dict[str, Any]:
    with _engine().begin() as conn:
        try:
            return store.record_outcome(conn, event_id, body.model_dump())
        except store.NotFound as exc:
            raise _404(exc) from exc
        except ValueError as exc:
            raise HTTPException(422, detail={"code": "INVALID_OUTCOME", "message": str(exc)}) from exc


# ---------------------------------------------------------------- decision and export
@router.post("/ventures/{vid}/decisions", status_code=201)
def snapshot_decision(vid: str, body: s.ManualDecision | None = None) -> dict[str, Any]:
    venture = _venture(vid)
    ev = _evaluate_today(venture)
    inputs_hash = content_hash(
        {k: venture[k] for k in ("claims", "scenarios", "experiments", "rubric_answers", "flags", "review_rounds")}
    )
    manual = None
    if body:
        manual = {
            **body.model_dump(),
            "at": store.now_iso(),
            "by": "user",
            "note": "User judgment. Not an AI-validated conclusion; the system recommendation is preserved alongside it.",
        }
    with _engine().begin() as conn:
        saved = store.save_decision(conn, vid, ev, inputs_hash, manual)
    return {**saved, "evaluation": ev}


@router.get("/ventures/{vid}/decisions")
def decisions(vid: str) -> list[dict[str, Any]]:
    with _engine().begin() as conn:
        return store.list_decisions(conn, vid)


@router.get("/ventures/{vid}/export")
def export(vid: str, format: str = Query("json", pattern="^(json|md)$")) -> Response:
    venture = _venture(vid)
    with _engine().begin() as conn:
        evidence = store.all_evidence(conn)
    ev = _evaluate_today(venture)
    if format == "md":
        return Response(
            export_svc.to_markdown(venture, ev, evidence, mode="local"),
            media_type="text/markdown",
            headers={"Content-Disposition": f'attachment; filename="{vid}-dossier.md"'},
        )
    body = export_svc.to_json(venture, ev, evidence, mode="local")
    return Response(
        json.dumps(body, indent=1, ensure_ascii=False),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{vid}-dossier.json"'},
    )


# ---------------------------------------------------------------- cross-venture research budget
def _budget_plan(request: dict[str, Any]) -> dict[str, Any]:
    ventures, evaluations = [], {}
    with _engine().begin() as conn:
        for vid in dict.fromkeys(request["venture_ids"]):
            try:
                ventures.append(store.load_venture(conn, vid))
            except store.NotFound:
                continue  # reported by the planner as an unknown venture
        latest = store.latest_decision_ids(conn, [v["id"] for v in ventures])
    for v in ventures:
        evaluations[v["id"]] = _evaluate_today(v)
    try:
        return plan_research_budget(request, build_context(ventures, evaluations, latest))
    except BudgetError as exc:
        raise HTTPException(422, detail={"code": "INVALID_BUDGET_PLAN", "message": str(exc)}) from exc


@router.post("/research-budget/plan")
def preview_budget_plan(body: s.BudgetPlanRequest) -> dict[str, Any]:
    return _budget_plan(body.model_dump())


@router.post("/research-budget/plans", status_code=201)
def save_budget_plan(body: s.BudgetPlanSave) -> dict[str, Any]:
    request = body.model_dump(exclude={"label"})
    result = _budget_plan(request)
    label = (
        body.label.strip() or f"{result['currency']} {result['limits']['cost']} / {result['limits']['effort_hours']} h"
    )
    with _engine().begin() as conn:
        return store.save_budget_plan(conn, request, result, label)


@router.get("/research-budget/plans")
def list_budget_plans() -> list[dict[str, Any]]:
    with _engine().begin() as conn:
        return store.list_budget_plans(conn)


# ---------------------------------------------------------------- customer concentration
def _concentration(vid: str, request: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    with _engine().begin() as conn:
        try:
            store.load_venture_exists(conn, vid)
            scenario = store.load_scenario(conn, vid, request["scenario_id"])
        except store.NotFound as exc:
            raise _404(exc) from exc
    try:
        result = analyze_concentration({**request, "scenario": scenario["inputs"]})
    except ConcentrationError as exc:
        raise HTTPException(422, detail={"code": "INVALID_CONCENTRATION", "message": str(exc)}) from exc
    return scenario, {**result, "scenario": {k: scenario[k] for k in ("id", "name", "version")}}


@router.post("/ventures/{vid}/concentration")
def preview_concentration(vid: str, body: s.ConcentrationRequest) -> dict[str, Any]:
    return _concentration(vid, body.model_dump())[1]


@router.post("/ventures/{vid}/concentration-analyses", status_code=201)
def save_concentration(vid: str, body: s.ConcentrationSave) -> dict[str, Any]:
    request = body.model_dump(exclude={"label"})
    scenario, result = _concentration(vid, request)
    pct = (Decimal(result["concentration"]["largest"]["share"]) * 100).quantize(Decimal("0.1"))
    label = body.label.strip() or f"{scenario['name']} v{scenario['version']}, largest share {pct}%"
    with _engine().begin() as conn:
        return store.save_concentration_analysis(conn, vid, request, result, label)


@router.get("/ventures/{vid}/concentration-analyses")
def list_concentration(vid: str) -> list[dict[str, Any]]:
    with _engine().begin() as conn:
        try:
            store.load_venture_exists(conn, vid)
        except store.NotFound as exc:
            raise _404(exc) from exc
        return store.list_concentration_analyses(conn, vid)


# ---------------------------------------------------------------- ideas
@router.post("/ideas/suggest")
def suggest_ideas(body: s.IdeaRequest) -> dict[str, Any]:
    st = get_settings()
    provider: Any = OllamaProvider(st, st.ollama_market_model)
    if body.consent_hosted and st.hosted_model_enabled:
        provider = HostedProvider(st)
    try:
        out, meta = provider.generate_structured(
            task=f"Suggest up to 3 hypothetical venture ideas. Industry: {body.industry}. Countries: {body.countries}. Budget: {body.budget}. Problem space: {body.problem_space}. Do not cite statistics.",
            schema=IdeaSuggestions,
            evidence_bundle=[],
            system_role="You brainstorm hypothetical ideas. They are not validated opportunities.",
            max_tokens=800,
            temperature=0.7,
        )
    except ProviderUnavailable as exc:
        raise HTTPException(503, detail={"code": "MODEL_UNAVAILABLE", "message": str(exc)}) from exc
    except ProviderOutputInvalid as exc:
        raise HTTPException(502, detail={"code": "MODEL_OUTPUT_INVALID", "message": str(exc)}) from exc
    return {
        "label": "HYPOTHESIS",
        "note": "AI-generated hypothetical ideas. Not validated opportunities.",
        "model": {"id": meta.model_id, "family": meta.family, "runtime": meta.runtime},
        "ideas": out.model_dump()["ideas"],
    }


# ---------------------------------------------------------------- analytics (DuckDB read models)
@router.post("/analytics/refresh")
def analytics_refresh() -> dict[str, Any]:
    from ...services import analytics

    return {
        "refreshed": analytics.refresh(_engine(), get_settings().analytics_duckdb_path),
        "queries": sorted(analytics.QUERIES),
    }


@router.get("/analytics/{name}")
def analytics_query(name: str) -> dict[str, Any]:
    from pathlib import Path

    from ...services import analytics

    if name not in analytics.QUERIES:
        raise HTTPException(
            404, detail={"code": "UNKNOWN_QUERY", "message": f"allowlisted queries: {sorted(analytics.QUERIES)}"}
        )
    path = get_settings().analytics_duckdb_path
    if not Path(path).exists():
        analytics.refresh(_engine(), path)
    return {"query": name, "rows": analytics.run(path, name), "source": "DuckDB read model refreshed from PostgreSQL"}


# ---------------------------------------------------------------- workspace
@router.post("/workspace/reset")
def reset_workspace(request: Request) -> dict[str, Any]:
    from ...seed import load_seed

    with _engine().begin() as conn:
        store.reset_workspace(conn)
        created = store.seed_from_fixture(conn, load_seed())
    return {"reset": True, "seeded": created}
