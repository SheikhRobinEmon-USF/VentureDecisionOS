"""Validation dependency planner (Week 4). Mirrored in packages/domain/src/validation-dependencies.ts.

Experiments in one venture may name prerequisite experiments. A prerequisite is satisfied only by
evidence: the upstream experiment SUCCEEDED with a CONFIRMED outcome. Circular dependencies are rejected
with the exact loop. The execution order is a deterministic topological order (ties follow the
experiment log: creation time, then id); each experiment's stage is one more than its deepest
prerequisite. Starting a test, or recording its result, while a prerequisite is unmet is refused.
"""

from __future__ import annotations

import heapq
from typing import Any

PLANNER_VERSION = "validation-dependencies-1.0.0"
NOT_STARTED = ("PROPOSED", "PLANNED")
EXECUTION = ("RUNNING", "SUCCEEDED", "FAILED", "INCONCLUSIVE")
CLOSED = ("FAILED", "INCONCLUSIVE", "ABANDONED")
MAX_PREREQUISITES = 10


class DependencyError(ValueError):
    """Invalid dependency graph: unknown, self, duplicate or circular prerequisite."""


class PrerequisiteUnmet(RuntimeError):
    """A test cannot start before its required upstream evidence exists."""

    def __init__(self, message: str, unmet: list[str]):
        super().__init__(message)
        self.unmet = unmet


def _sort_key(e: dict[str, Any]) -> tuple[str, str]:
    return (e.get("created_at") or "", e["id"])


def satisfied(e: dict[str, Any]) -> bool:
    return e.get("status") == "SUCCEEDED" and e.get("outcome_status") == "CONFIRMED"


def _prereqs(e: dict[str, Any]) -> list[str]:
    return list(e.get("prerequisite_ids") or [])


def find_cycle(experiments: list[dict[str, Any]]) -> list[str] | None:
    """Return one cycle as [a, b, ..., a], rotated to start at its smallest id, or None."""
    ids = {e["id"] for e in experiments}
    graph = {e["id"]: sorted(p for p in _prereqs(e) if p in ids) for e in experiments}
    color: dict[str, int] = {}
    stack: list[str] = []

    def visit(node: str) -> list[str] | None:
        color[node] = 1
        stack.append(node)
        for nxt in graph[node]:
            if color.get(nxt) == 1:
                loop = stack[stack.index(nxt) :]
                i = loop.index(min(loop))
                loop = loop[i:] + loop[:i]
                return [*loop, loop[0]]
            if color.get(nxt) is None:
                found = visit(nxt)
                if found:
                    return found
        stack.pop()
        color[node] = 2
        return None

    for node in sorted(graph):
        if color.get(node) is None:
            found = visit(node)
            if found:
                return found
    return None


def validate_graph(experiments: list[dict[str, Any]]) -> None:
    ids = {e["id"] for e in experiments}
    for e in sorted(experiments, key=lambda x: x["id"]):
        pre = _prereqs(e)
        if len(pre) > MAX_PREREQUISITES:
            raise DependencyError(f"{e['id']}: at most {MAX_PREREQUISITES} prerequisites")
        if len(set(pre)) != len(pre):
            raise DependencyError(f"{e['id']}: a prerequisite is listed twice")
        if e["id"] in pre:
            raise DependencyError(f"{e['id']}: an experiment cannot depend on itself")
        unknown = sorted(p for p in pre if p not in ids)
        if unknown:
            raise DependencyError(
                f"{e['id']}: unknown prerequisite {', '.join(unknown)} (must be an experiment in the same venture)"
            )
    loop = find_cycle(experiments)
    if loop:
        raise DependencyError(f"circular dependency: {' -> '.join(loop)}")


def unmet_prerequisites(experiments: list[dict[str, Any]], eid: str) -> list[str]:
    by_id = {e["id"]: e for e in experiments}
    return [p for p in _prereqs(by_id[eid]) if not satisfied(by_id[p])]


def check_transition(experiments: list[dict[str, Any]], eid: str, new_status: str) -> dict[str, Any] | None:
    """Raise PrerequisiteUnmet when a not-started test would start without its evidence.

    Returns the start record to store (or None when the change is not a start)."""
    by_id = {e["id"]: e for e in experiments}
    current = by_id[eid].get("status")
    if current not in NOT_STARTED or new_status not in EXECUTION:
        return None
    unmet = unmet_prerequisites(experiments, eid)
    if unmet:
        detail = ", ".join(
            f"{p} is {by_id[p].get('status')}{'' if by_id[p].get('status') != 'SUCCEEDED' else ' without a CONFIRMED outcome'}"
            for p in unmet
        )
        raise PrerequisiteUnmet(
            f"cannot start {eid}: prerequisite evidence missing ({detail}); a prerequisite needs SUCCEEDED with a CONFIRMED outcome",
            unmet,
        )
    return {"prerequisite_ids": _prereqs(by_id[eid]), "prerequisites_satisfied": True}


def _ratio(part: int, whole: int) -> str:
    q = part * 10000 // whole
    return f"{q // 10000}.{q % 10000:04d}"


def plan_dependencies(experiments: list[dict[str, Any]]) -> dict[str, Any]:
    validate_graph(experiments)
    by_id = {e["id"]: e for e in experiments}
    dependents: dict[str, list[str]] = {e["id"]: [] for e in experiments}
    indegree = {e["id"]: len(_prereqs(e)) for e in experiments}
    for e in experiments:
        for p in _prereqs(e):
            dependents[p].append(e["id"])
    heap = [(_sort_key(e), e["id"]) for e in experiments if indegree[e["id"]] == 0]
    heapq.heapify(heap)
    order: list[str] = []
    while heap:
        _, node = heapq.heappop(heap)
        order.append(node)
        for d in dependents[node]:
            indegree[d] -= 1
            if indegree[d] == 0:
                heapq.heappush(heap, (_sort_key(by_id[d]), d))
    stage: dict[str, int] = {}
    state: dict[str, str] = {}
    items = []
    for eid in order:
        e = by_id[eid]
        pre = _prereqs(e)
        stage[eid] = 1 + max((stage[p] for p in pre), default=0)
        unmet = [p for p in pre if not satisfied(by_id[p])]
        blockers = [p for p in unmet if state[p] in ("CLOSED", "BLOCKED")]
        status = e.get("status")
        if satisfied(e):
            s, reason = "SATISFIED", "succeeded with a confirmed outcome; evidence for dependent tests"
        elif status == "RUNNING":
            s, reason = "RUNNING", "in progress"
        elif status == "SUCCEEDED":
            s, reason = (
                "AWAITING_CONFIRMATION",
                "succeeded but the outcome is not CONFIRMED, so it does not satisfy dependents yet",
            )
        elif status in CLOSED:
            s, reason = "CLOSED", f"{status.lower()} without confirmed evidence; dependents cannot rely on it"
        elif blockers:
            s, reason = "BLOCKED", f"upstream {', '.join(blockers)} closed without confirmed evidence; revisit the plan"
        elif unmet:
            s, reason = "WAITING", f"waiting for {', '.join(unmet)}"
        else:
            s, reason = "READY", "all prerequisites satisfied" if pre else "no prerequisites"
        state[eid] = s
        start = e.get("start_check")
        items.append(
            {
                "id": eid,
                "title": e.get("title") or eid,
                "hypothesis": e.get("hypothesis") or None,
                "status": status,
                "outcome_status": e.get("outcome_status"),
                "prerequisite_ids": pre,
                "dependent_ids": sorted(dependents[eid], key=lambda d: _sort_key(by_id[d])),
                "stage": stage[eid],
                "state": s,
                "reason": reason,
                "unmet_prerequisite_ids": unmet,
                "started_with_prerequisites": None if not start else bool(start.get("prerequisites_satisfied")),
            }
        )
    ready = [i["id"] for i in items if i["state"] == "READY"]
    nxt = next((i for i in items if i["state"] == "READY" and i["status"] == "PLANNED"), None) or next(
        (i for i in items if i["state"] == "READY"), None
    )
    executed = [i for i in items if i["status"] in EXECUTION]
    recorded = [i for i in executed if i["started_with_prerequisites"] is not None]
    ok = sum(1 for i in recorded if i["started_with_prerequisites"])
    return {
        "planner_version": PLANNER_VERSION,
        "order": order,
        "stages": max(stage.values(), default=0),
        "items": items,
        "edges": [[p, i["id"]] for i in items for p in i["prerequisite_ids"]],
        "ready": ready,
        "next": {"id": nxt["id"], "title": nxt["title"], "stage": nxt["stage"]} if nxt else None,
        "kpi": {
            "executed": len(executed),
            "recorded": len(recorded),
            "with_prerequisites_satisfied": ok,
            "unrecorded": len(executed) - len(recorded),
            "ratio": _ratio(ok, len(recorded)) if recorded else None,
        },
        "rule": "A prerequisite is satisfied only by an upstream experiment that SUCCEEDED with a CONFIRMED outcome.",
    }
