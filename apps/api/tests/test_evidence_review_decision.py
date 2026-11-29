import copy

from venture_os.services.decision import decide, evidence_confidence, score_readiness
from venture_os.services.dossier import evaluate_round, evaluate_venture
from venture_os.services.evidence import detect_contradictions, verify_claim
from venture_os.services.forecasts import brier_score, lock_version, log_loss, verify_chain


def snap(seed):
    return seed["snapshots"][0]


def test_quote_must_exist_and_number_must_match(seed):
    line = seed["evidence"][0]["excerpt"]
    ok = verify_claim(
        {
            "text": "x",
            "kind": "OFFICIAL_STATISTIC",
            "quote": line,
            "metric_value": "121.92",
            "metric_unit": "BDT/USD",
            "period": "2025",
            "geography": "BD",
        },
        snap(seed),
    )
    assert ok["state"] == "VERIFIED"
    assert (
        verify_claim({"text": "x", "kind": "DOCUMENTED_FACT", "quote": "invented sentence"}, snap(seed))["state"]
        == "UNVERIFIED"
    )
    assert (
        verify_claim(
            {"text": "x", "kind": "OFFICIAL_STATISTIC", "quote": line, "metric_value": "99", "metric_unit": "u"},
            snap(seed),
        )["state"]
        == "UNVERIFIED"
    )


def test_causal_claim_from_descriptive_quote_is_not_verified(seed):
    r = verify_claim(
        {"text": "Rates rose because of policy", "kind": "DOCUMENTED_FACT", "quote": seed["evidence"][0]["excerpt"]},
        snap(seed),
    )
    assert r["state"] == "UNVERIFIED" and "causation" in r["reasons"][-1]


def test_blocked_source_never_verifies(seed):
    assert (
        verify_claim(
            {"text": "x", "kind": "DOCUMENTED_FACT", "quote": "anything"}, {"status": "BLOCKED", "text": "anything"}
        )["state"]
        == "UNVERIFIED"
    )
    assert verify_claim({"text": "x", "kind": "DOCUMENTED_FACT", "quote": "x"}, None)["state"] == "MISSING"


def test_different_periods_are_not_contradictions():
    claims = [
        {"id": "a", "metric_key": "M", "metric_value": "10", "period": "2023", "geography": "US", "state": "VERIFIED"},
        {"id": "b", "metric_key": "M", "metric_value": "20", "period": "2024", "geography": "US", "state": "VERIFIED"},
        {"id": "c", "metric_key": "M", "metric_value": "30", "period": "2024", "geography": "US", "state": "VERIFIED"},
    ]
    out = detect_contradictions(claims)
    assert len(out) == 1 and out[0]["claim_ids"] == ["b", "c"]


def test_invented_citation_rejected_and_single_family_limited(seed):
    cf = next(v for v in seed["ventures"] if v["id"] == "clinicflow")
    ev = evaluate_round(cf["review_rounds"][0])
    assert any("ev-invented-pricing-survey" in p for x in ev["audits"]["finance"]["rejected"] for p in x["problems"])
    sb = next(v for v in seed["ventures"] if v["id"] == "shonar-budget")
    m = evaluate_round(sb["review_rounds"][0])["metrics"]
    assert m["status"] == "LIMITED_INDEPENDENCE" and not m["cross_family_reviewed"]


def test_aligned_requires_two_families_and_coverage(seed):
    ab = copy.deepcopy(next(v for v in seed["ventures"] if v["id"] == "auditbridge"))
    r = ab["review_rounds"][0]
    for c in r["bundle"]["claims"]:
        c["material"] = c["id"] in ("ab-c01", "ab-c05", "ab-c12")
    m = evaluate_round(r)["metrics"]
    assert m["status"] == "ALIGNED" and m["agreement_ratio"] == "1.0000"
    r["reviewers"][1]["family"] = r["reviewers"][0]["family"]  # same family cannot masquerade as two
    assert evaluate_round(r)["metrics"]["status"] == "LIMITED_INDEPENDENCE"


def test_critical_dissent_blocks_build(seed):
    v = copy.deepcopy(seed["ventures"][2])
    for c in v["claims"]:
        if c["state"] == "HYPOTHESIS":
            c["state"] = "VERIFIED"
    review = {"status": "ALIGNED", "critical_unresolved": [{"claim_id": "ab-c06"}]}
    readiness = {"scorable": True, "score": "95", "coverage": "1"}
    d = decide(
        {
            "claims": v["claims"],
            "readiness": readiness,
            "confidence": {"level": "HIGH"},
            "review": review,
            "economics": None,
            "experiments": [{"id": "e", "title": "t", "status": "SUCCEEDED", "outcome_status": "CONFIRMED"}],
            "flags": [],
        }
    )
    assert d["recommendation"] != "BUILD"
    assert any(r["code"] == "CRITICAL_DISSENT" for r in d["reasons"])


def test_not_scorable_is_not_zero(seed):
    r = score_readiness({}, {})
    assert r["score"] is None and r["display"] == "Not scorable"


def test_missing_evidence_forces_insufficient(seed):
    v = seed["ventures"][1]
    assert evaluate_venture(v)["decision"]["recommendation"] == "INSUFFICIENT_EVIDENCE"


def test_confidence_unknown_without_support():
    assert evidence_confidence([{"material": True, "state": "HYPOTHESIS"}], ["US"], 2026)["level"] == "UNKNOWN"


def test_forecast_chain_and_tamper_detection(seed):
    f = seed["ventures"][0]["forecasts"][0]
    v2 = lock_version(
        f["event"], f["versions"], {"locked_at": "2027-01-10T00:00:00+00:00", "created_by": "t", "probability": "0.4"}
    )
    assert v2["previous_version_hash"] == f["versions"][0]["version_hash"]
    assert verify_chain(f["event"], [*f["versions"], v2])["valid"]
    tampered = {**f["versions"][0], "probability": "0.99"}
    assert verify_chain(f["event"], [tampered, v2])["broken_at"] == 1


def test_brier_log_loss_engineering_fixture():
    pairs = [(0.9, 1), (0.2, 0), (0.6, 1), (0.4, 0)]  # synthetic labeled fixture, not real-world accuracy
    assert round(brier_score(pairs), 4) == 0.0925
    assert 0 < log_loss(pairs) < 1
