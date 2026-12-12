import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

pytestmark = pytest.mark.db


def test_health_and_capabilities(client):
    assert client.get("/healthz").json()["database"] == "ok"
    cap = client.get("/api/v1/capabilities").json()
    assert cap["hosted"]["enabled"] is False
    assert cap["independent_families_available"] == 0
    assert "key" not in str(cap["hosted"]).lower().replace("key_configured", "")


def test_seeded_ventures_and_evaluation(client):
    ids = {v["id"] for v in client.get("/api/v1/ventures").json()}
    assert {"clinicflow", "shonar-budget", "auditbridge"} <= ids
    ev = client.get("/api/v1/ventures/clinicflow/evaluation").json()
    assert ev["decision"]["recommendation"] in ("EXPERIMENT", "INSUFFICIENT_EVIDENCE")
    assert ev["decision"]["success_probability"] is None


def test_compute_can_include_assumption_breakpoints(client, seed):
    inputs = next(s["inputs"] for s in seed["ventures"][0]["scenarios"] if s["id"] == "cf-s-base")
    path = "/api/v1/economics/compute"
    assert "assumption_breakpoints" not in client.post(path, json=inputs).json()
    response = client.post(path, params={"include_breakpoints": True}, json=inputs)
    assert response.status_code == 200
    first = response.json()["assumption_breakpoints"][0]
    assert first["driver"] == "price_per_customer_monthly"
    assert first["viable"]["value"] == "222.45"
    assert first["unviable"]["value"] == "222.44"


def test_create_edit_venture_with_revision_conflict(client):
    v = client.post(
        "/api/v1/ventures", json={"name": "Test Co", "idea": "A tool that does a testable thing", "countries": ["US"]}
    ).json()
    assert v["claims"][0]["state"] == "HYPOTHESIS"
    r = client.patch(f"/api/v1/ventures/{v['id']}", json={"expected_revision": v["revision"], "buyer": "Ops lead"})
    assert r.status_code == 200 and r.json()["buyer"] == "Ops lead"
    stale = client.patch(f"/api/v1/ventures/{v['id']}", json={"expected_revision": v["revision"], "buyer": "x"})
    assert stale.status_code == 409


def test_claim_verification_through_api(client, seed):
    line = seed["evidence"][0]["excerpt"]
    snap = seed["snapshots"][0]["id"]
    ok = client.post(
        "/api/v1/ventures/auditbridge/claims",
        json={
            "text": "BD FX 2025",
            "kind": "OFFICIAL_STATISTIC",
            "quote": line,
            "snapshot_id": snap,
            "metric_value": "121.92",
            "metric_unit": "BDT per USD",
            "period": "2025",
            "geography": "BD",
        },
    ).json()
    assert ok["state"] == "VERIFIED" and ok["evidence_ids"]
    bad = client.post(
        "/api/v1/ventures/auditbridge/claims",
        json={"text": "Made up", "quote": "the market will triple", "snapshot_id": snap},
    ).json()
    assert bad["state"] == "UNVERIFIED" and bad["evidence_ids"] == []


def test_forecast_append_only(client, engine):
    ev = client.post(
        "/api/v1/ventures/clinicflow/forecast-events",
        json={
            "title": "Pilot",
            "outcome_definition": ">= 10 accepted offers",
            "denominator": "offers sent",
            "geography": "US",
            "start_date": "2027-01-01",
            "deadline": "2027-03-31",
            "evaluator": "founder",
            "evidence_standard": "signed offer",
        },
    ).json()
    v1 = client.post(
        f"/api/v1/forecast-events/{ev['id']}/versions", json={"probability": "0.2", "rationale": "first"}
    ).json()
    assert v1["calibration"] == "UNCALIBRATED"
    assert client.patch(f"/api/v1/forecast-events/{ev['id']}/versions/{v1['version_hash']}", json={}).status_code == 409
    assert (
        client.post(f"/api/v1/forecast-events/{ev['id']}/versions", json={"calibration": "CALIBRATED"}).status_code
        == 422
    )
    v2 = client.post(f"/api/v1/forecast-events/{ev['id']}/versions", json={"probability": "0.3"}).json()
    assert v2["previous_version_hash"] == v1["version_hash"]
    out = client.post(
        f"/api/v1/forecast-events/{ev['id']}/outcomes", json={"status": "PENDING", "note": "illustrative"}
    ).json()
    assert out["applies_to_version_hash"] == v2["version_hash"]
    with pytest.raises(DBAPIError, match="append-only"), engine.begin() as conn:
        conn.execute(text("UPDATE forecast_versions SET payload = '{}'::jsonb"))
    with pytest.raises(DBAPIError, match="append-only"), engine.begin() as conn:
        conn.execute(text("DELETE FROM forecast_outcomes"))


def test_bad_event_dates(client):
    r = client.post(
        "/api/v1/ventures/clinicflow/forecast-events",
        json={
            "title": "x x",
            "outcome_definition": "x x x",
            "denominator": "dd",
            "geography": "US",
            "start_date": "2027-05-01",
            "deadline": "2027-01-01",
            "evaluator": "me",
            "evidence_standard": "doc",
        },
    )
    assert r.status_code == 422


def test_scenario_versions_immutable(client):
    base = client.get("/api/v1/ventures/clinicflow").json()["scenarios"][1]
    s2 = client.post(
        "/api/v1/ventures/clinicflow/scenarios",
        json={
            "name": base["name"],
            "parent_id": base["id"],
            "inputs": {**base["inputs"], "fixed_costs_monthly": "7000"},
        },
    ).json()
    assert s2["version"] == 2 and s2["parent_id"] == base["id"]
    bad = client.post(
        "/api/v1/ventures/clinicflow/scenarios",
        json={"name": "x", "inputs": {**base["inputs"], "monthly_churn_rate": "2"}},
    )
    assert bad.status_code == 422


def test_research_run_failure_is_visible_and_deduplicated(client, engine, monkeypatch):
    from venture_os.providers import worldbank
    from venture_os.workers import research_worker as w

    def boom(*a, **k):
        raise worldbank.WorldBankUnavailable("simulated outage")

    monkeypatch.setattr(worldbank, "fetch_indicators", boom)
    payload = {"venture_id": "clinicflow", "countries": ["US"], "urls": ["https://evil.example.com/x"]}
    r1 = client.post("/api/v1/research-runs", json=payload)
    r2 = client.post("/api/v1/research-runs", json=payload)
    assert r1.status_code == 202 and r2.json()["deduplicated"] and r2.json()["id"] == r1.json()["id"]
    before = len(client.get("/api/v1/ventures/clinicflow").json()["claims"])
    w.drain(engine)
    run = client.get(f"/api/v1/research-runs/{r1.json()['id']}").json()
    assert run["status"] == "SUCCEEDED"
    steps = {s["name"].split(" ")[0]: s for s in run["steps"]}
    assert steps["worldbank"]["status"] == "FAILED"
    assert steps["ingest"]["status"] == "BLOCKED" and "NOT_ALLOWLISTED" in steps["ingest"]["detail"]
    after = client.get("/api/v1/ventures/clinicflow").json()
    assert len(after["claims"]) == before  # nothing invented
    assert any(s["status"] == "BLOCKED" for s in after["sources"])


def test_research_cancel_and_lease_recovery(client, engine):
    from venture_os.workers import research_worker as w

    r = client.post(
        "/api/v1/research-runs", json={"venture_id": "auditbridge", "countries": ["BD"], "use_worldbank": False}
    ).json()
    assert client.post(f"/api/v1/research-runs/{r['id']}/cancel").json()["status"] == "CANCELLED"
    r2 = client.post(
        "/api/v1/research-runs", json={"venture_id": "auditbridge", "countries": ["US"], "use_worldbank": False}
    ).json()
    run = w.claim_next(engine, "crashed-worker")
    assert run["id"] == r2["id"]
    with engine.begin() as conn:
        conn.execute(
            text("UPDATE research_runs SET lease_expires_at = now() - interval '1 minute' WHERE id=:i"), {"i": r2["id"]}
        )
    assert w.recover_expired(engine) == 1
    w.drain(engine)
    assert client.get(f"/api/v1/research-runs/{r2['id']}").json()["status"] == "SUCCEEDED"


def test_review_without_models_is_honest(client):
    r = client.post("/api/v1/ventures/clinicflow/review-rounds").json()
    assert r["round"]["fixture_kind"] == "NO_REVIEWERS"
    assert r["evaluation"]["metrics"]["status"] == "LIMITED_INDEPENDENCE"
    assert all(not x["available"] for x in r["round"]["reviewers"])


def test_review_with_fixture_providers(client, monkeypatch):
    import json

    from venture_os.api.v1 import routes
    from venture_os.providers.llm import FixtureProvider

    out = json.dumps(
        {
            "verdicts": [
                {"claim_id": "cf-c02", "verdict": "SUPPORTED", "evidence_ids": ["ev-wdi-IT.NET.USER.ZS-US"]},
                {"claim_id": "cf-c06", "verdict": "SUPPORTED", "evidence_ids": ["ev-made-up"]},
            ]
        }
    )
    providers = {"market": FixtureProvider("alpha", ["not json", out]), "skeptic": FixtureProvider("alpha", [out])}
    monkeypatch.setattr(
        routes, "OllamaProvider", lambda st, model: providers["market"] if model == "m" else providers["skeptic"]
    )
    monkeypatch.setattr(routes.get_settings(), "ollama_market_model", "m")
    monkeypatch.setattr(routes.get_settings(), "ollama_skeptic_model", "s")
    r = client.post("/api/v1/ventures/clinicflow/review-rounds").json()
    market = next(x for x in r["round"]["reviewers"] if x["role"] == "market")
    assert market["available"] and market["meta"]["retries"] == 1
    assert r["round"]["fixture_kind"] == "FIXTURE_RUN"
    rejected = r["evaluation"]["audits"]["market"]["rejected"]
    assert rejected and "ev-made-up" in rejected[0]["problems"][0]
    assert r["evaluation"]["metrics"]["status"] == "LIMITED_INDEPENDENCE"


def test_decision_snapshot_and_manual_override(client):
    d = client.post("/api/v1/ventures/auditbridge/decisions").json()
    assert d["manual"] is None
    m = client.post(
        "/api/v1/ventures/auditbridge/decisions", json={"decision": "BUILD", "rationale": "Founder conviction"}
    ).json()
    assert m["recommendation"] != "BUILD" and m["manual"]["decision"] == "BUILD"
    assert "Not an AI-validated" in m["manual"]["note"]
    v = client.get("/api/v1/ventures/auditbridge").json()
    assert v["manual_decision"]["decision"] == "BUILD"


def test_expiration_revalidates_saved_decisions_and_preserves_forecasts(client, monkeypatch):
    from datetime import UTC, datetime

    from venture_os.api.v1 import routes
    from venture_os.services.forecasts import verify_chain

    class Clock(datetime):
        day = datetime(2027, 11, 28, tzinfo=UTC)

        @classmethod
        def now(cls, tz=None):
            return cls.day.astimezone(tz)

    monkeypatch.setattr(routes, "datetime", Clock)
    root = "/api/v1/ventures/clinicflow"
    before = client.get(root).json()["forecasts"]
    saved = client.post(f"{root}/decisions")
    assert saved.status_code == 201
    saved = saved.json()
    prior = saved["evaluation"]["evidence_freshness"]
    assert any(row["status"] == "DUE_SOON" and row["days_remaining"] == 1 for row in prior["rows"])

    Clock.day = datetime(2027, 11, 29, tzinfo=UTC)
    result = client.get(f"{root}/evaluation").json()
    freshness = result["evidence_freshness"]
    assert freshness["decision_status"] == "REVALIDATION_REQUIRED"
    expired = {row["evidence_id"]: row["claim_ids"] for row in freshness["rows"] if row["status"] == "EXPIRED"}
    assert expired == {
        "ev-wdi-IT.NET.USER.ZS-US": ["cf-c02"],
        "ev-wdi-NY.GDP.PCAP.CD-US": ["cf-c03"],
        "ev-wdi-SP.POP.TOTL-US": ["cf-c01"],
    }
    history = result["decision_freshness_history"]
    assert (history["tracked"], history["current"], history["legacy"]) == (1, 0, 0)
    assert history["decisions"] == [
        {
            "id": saved["id"],
            "recommendation": saved["recommendation"],
            "status": "REVALIDATION_REQUIRED",
            "expired_claim_ids": ["cf-c02"],
        }
    ]
    assert client.get(f"{root}/decisions").json()[0]["recommendation"] == saved["recommendation"]
    after = client.get(root).json()["forecasts"]
    assert before == after
    assert all(verify_chain(item["event"], item["versions"])["valid"] for item in after)
    assert "## Evidence expiration" in client.get(f"{root}/export?format=md").text


def test_exports(client):
    md = client.get("/api/v1/ventures/clinicflow/export?format=md")
    assert md.status_code == 200 and "# ClinicFlow" in md.text and "UNCALIBRATED" in md.text
    js = client.get("/api/v1/ventures/clinicflow/export?format=json").json()
    assert js["evaluation"]["decision"]["model_prose_used"] is False and js["evidence"]
    assert "## Competitor comparison" in md.text
    assert [c["id"] for c in js["competitors"]] == ["cf-comp-nexhealth", "cf-comp-weave"]
    for vendor in js["competitors"]:
        assert vendor["pricing"] == "Unknown"
        (claim_id,) = vendor["claim_ids"]
        claim = next(c for c in js["claims"] if c["id"] == claim_id)
        assert claim["state"] == "UNVERIFIED"
        assert not claim["snapshot_id"] and not claim["evidence_ids"]
        assert not claim["material"] and not claim["critical"]
        (source_id,) = claim["source_ids"]
        source = next(s for s in js["sources"] if s["id"] == source_id)
        assert source["publisher"] == vendor["name"]
        assert source["locator"] and source["retrieved_at"].startswith("2026-11-30")
        assert source["status"] == "NOT_COLLECTED"
        assert client.get(f"/api/v1/snapshots/{source_id}").status_code == 404
        row = next(line for line in md.text.splitlines() if line.startswith(f"| {vendor['name']} |"))
        assert all(value in row for value in ("UNVERIFIED", claim_id, source["url"], "2026-11-30", "| Unknown |"))


def test_reseed_adds_comparison_to_existing_clinicflow(engine, seed):
    import copy

    from venture_os.db import store

    older = copy.deepcopy(seed)
    clinicflow = next(v for v in older["ventures"] if v["id"] == "clinicflow")
    clinicflow["name"] = "My clinic concept"
    clinicflow["competitors"] = []
    for key in ("claims", "sources"):
        clinicflow[key] = [item for item in clinicflow[key] if item["label"] != "VENDOR_DOCUMENTED"]
    with engine.begin() as conn:
        store.reset_workspace(conn)
        store.seed_from_fixture(conn, older)
        before = store.load_venture(conn, "clinicflow")
        assert store.seed_from_fixture(conn, seed) == []
        after = store.load_venture(conn, "clinicflow")
        assert after["name"] == before["name"] == "My clinic concept"
        assert after["review_rounds"] == before["review_rounds"]
        assert len(after["claims"]) == len(before["claims"]) + 2
        assert len(after["competitors"]) == 2
        assert store.seed_from_fixture(conn, seed) == []
        assert store.load_venture(conn, "clinicflow") == after


def test_ideas_without_model_returns_503(client):
    r = client.post("/api/v1/ideas/suggest", json={"industry": "logistics", "countries": ["BD"]})
    assert r.status_code == 503 and r.json()["detail"]["code"] == "MODEL_UNAVAILABLE"


def test_cors_only_local_origins(client):
    ok = client.options(
        "/api/v1/ventures", headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"}
    )
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
    bad = client.options(
        "/api/v1/ventures", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"}
    )
    assert "access-control-allow-origin" not in bad.headers


def test_reset_workspace(client):
    client.post("/api/v1/ventures", json={"name": "Temp", "idea": "temporary venture idea", "countries": ["BD"]})
    client.post("/api/v1/workspace/reset")
    assert {v["id"] for v in client.get("/api/v1/ventures").json()} == {"clinicflow", "shonar-budget", "auditbridge"}


def test_duckdb_analytics_allowlist(client, tmp_path, monkeypatch):
    from venture_os.config import get_settings

    monkeypatch.setattr(get_settings(), "analytics_duckdb_path", str(tmp_path / "a.duckdb"))
    r = client.post("/api/v1/analytics/refresh").json()
    assert r["refreshed"]["claims"] >= 30 and r["refreshed"]["observations"] >= 16
    rows = client.get("/api/v1/analytics/indicator_comparison").json()["rows"]
    fx = next(x for x in rows if x["indicator"] == "PA.NUS.FCRF" and x["country"] == "BD")
    assert fx["value"].startswith("121.92")
    support = {x["venture_id"]: x for x in client.get("/api/v1/analytics/material_support").json()["rows"]}
    assert support["clinicflow"]["supported"] < support["clinicflow"]["material"]
    assert client.get("/api/v1/analytics/DROP TABLE claims").status_code == 404
