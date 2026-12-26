"""Validation dependency planner: hand-checked fixtures, brute-force cycle oracle and transition rules."""

import itertools
import json
from functools import cache
from pathlib import Path

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from venture_os.services.validation_dependencies import (
    DependencyError,
    PrerequisiteUnmet,
    check_transition,
    plan_dependencies,
)

FIX = json.loads(
    (Path(__file__).resolve().parents[3] / "tests/fixtures/validation_dependency_fixtures.json").read_text()
)


def assert_valid_order(experiments, order):
    assert sorted(order) == sorted(e["id"] for e in experiments)
    pos = {eid: i for i, eid in enumerate(order)}
    for e in experiments:
        for p in e["prerequisite_ids"]:
            assert pos[p] < pos[e["id"]], f"{e['id']} scheduled before its prerequisite {p}"


@pytest.mark.parametrize("case", FIX["valid"], ids=[c["name"] for c in FIX["valid"]])
def test_valid_fixture(case):
    plan = plan_dependencies(case["experiments"])
    exp = case["expected"]
    assert plan["order"] == exp["order"]
    assert_valid_order(case["experiments"], plan["order"])
    items = {i["id"]: i for i in plan["items"]}
    for eid, state in (exp.get("states") or {}).items():
        assert items[eid]["state"] == state, eid
    for eid, stage in (exp.get("stages") or {}).items():
        assert items[eid]["stage"] == stage, eid
    for eid, unmet in (exp.get("unmet") or {}).items():
        assert items[eid]["unmet_prerequisite_ids"] == unmet
    if "ready" in exp:
        assert plan["ready"] == exp["ready"]
    if "next" in exp:
        assert (plan["next"] or {}).get("id") == exp["next"]
    if "kpi" in exp:
        assert plan["kpi"] == exp["kpi"]


@pytest.mark.parametrize("case", FIX["rejected"], ids=[c["name"] for c in FIX["rejected"]])
def test_invalid_graphs_are_rejected(case):
    with pytest.raises(DependencyError) as exc:
        plan_dependencies(case["experiments"])
    assert str(exc.value) == case["error"]


def oracle_has_order(nodes, edges):
    """Brute force: a valid execution order exists iff some permutation respects every prerequisite."""
    for perm in itertools.permutations(nodes):
        pos = {n: i for i, n in enumerate(perm)}
        if all(pos[p] < pos[c] for p, c in edges):
            return True
    return False


@settings(max_examples=150, deadline=None)
@given(
    n=st.integers(1, 6),
    raw=st.lists(st.tuples(st.integers(0, 5), st.integers(0, 5)), max_size=12),
    statuses=st.lists(
        st.sampled_from(["PROPOSED", "PLANNED", "RUNNING", "SUCCEEDED", "FAILED", "ABANDONED"]), min_size=6, max_size=6
    ),
)
def test_engine_rejects_exactly_the_cyclic_graphs(n, raw, statuses):
    nodes = [f"e{i}" for i in range(n)]
    edges = sorted({(nodes[a % n], nodes[b % n]) for a, b in raw if a % n != b % n})
    experiments = [
        {
            "id": node,
            "title": node,
            "status": statuses[i],
            "outcome_status": "CONFIRMED" if statuses[i] == "SUCCEEDED" else None,
            "prerequisite_ids": sorted(p for p, c in edges if c == node),
        }
        for i, node in enumerate(nodes)
    ]
    if oracle_has_order(nodes, edges):
        plan = plan_dependencies(experiments)
        assert_valid_order(experiments, plan["order"])
        pre = {e["id"]: e["prerequisite_ids"] for e in experiments}

        @cache
        def depth(node):
            return 1 + max((depth(p) for p in pre[node]), default=0)

        assert {i["id"]: i["stage"] for i in plan["items"]} == {node: depth(node) for node in nodes}
        for item in plan["items"]:
            if item["state"] == "READY":
                assert not item["unmet_prerequisite_ids"]
        assert plan_dependencies(list(reversed(experiments)))["order"] == plan["order"]
    else:
        with pytest.raises(DependencyError, match="circular dependency"):
            plan_dependencies(experiments)


def test_start_is_refused_until_upstream_evidence_exists():
    ex = [
        {"id": "a", "status": "PLANNED", "prerequisite_ids": []},
        {"id": "b", "status": "PLANNED", "prerequisite_ids": ["a"]},
    ]
    for status in ("RUNNING", "SUCCEEDED", "FAILED", "INCONCLUSIVE"):
        with pytest.raises(PrerequisiteUnmet, match="cannot start b: prerequisite evidence missing") as exc:
            check_transition(ex, "b", status)
        assert exc.value.unmet == ["a"]
    assert check_transition(ex, "b", "PLANNED") is None  # planning ahead is allowed
    assert check_transition(ex, "b", "ABANDONED") is None
    ex[0].update(status="SUCCEEDED", outcome_status="SELF_REPORTED")
    with pytest.raises(PrerequisiteUnmet, match="a is SUCCEEDED without a CONFIRMED outcome"):
        check_transition(ex, "b", "RUNNING")
    ex[0]["outcome_status"] = "CONFIRMED"
    assert check_transition(ex, "b", "RUNNING") == {"prerequisite_ids": ["a"], "prerequisites_satisfied": True}
    ex[1]["status"] = "RUNNING"
    assert check_transition(ex, "b", "SUCCEEDED") is None  # already started: not a new start
