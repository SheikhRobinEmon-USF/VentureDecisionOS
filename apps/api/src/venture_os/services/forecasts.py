"""Append-only forecast ledger logic (PRD section 9). Database triggers also block UPDATE/DELETE."""

from __future__ import annotations

from typing import Any

from .canonical import content_hash

OUTCOME_STATUSES = ("CONFIRMED", "SELF_REPORTED", "DISPUTED", "PENDING", "EXPIRED", "MISSING")
CALIBRATION_LABEL = "UNCALIBRATED"  # CALIBRATED is disabled until an approved validation protocol exists


class LedgerError(ValueError):
    pass


def version_payload(event: dict[str, Any], version: dict[str, Any]) -> dict[str, Any]:
    p = version.get("probability")
    if p not in (None, ""):
        from decimal import Decimal

        dp = Decimal(str(p))
        if not Decimal(0) <= dp <= Decimal(1):
            raise LedgerError("probability must be between 0 and 1")
        p = format(dp.normalize(), "f")
    if version.get("calibration", CALIBRATION_LABEL) != CALIBRATION_LABEL:
        raise LedgerError("only UNCALIBRATED forecasts are allowed in the MVP")
    return {
        "event_id": event["id"],
        "event_definition_hash": content_hash(event_definition(event)),
        "version_number": version["version_number"],
        "previous_version_hash": version.get("previous_version_hash"),
        "locked_at": version["locked_at"],
        "created_by": version["created_by"],
        "evidence_snapshot_id": version.get("evidence_snapshot_id"),
        "assumptions": version.get("assumptions") or [],
        "probability": p,
        "calibration": CALIBRATION_LABEL,
        "confidence_label": version.get("confidence_label"),
        "rationale": version.get("rationale") or "",
    }


def event_definition(event: dict[str, Any]) -> dict[str, Any]:
    keys = (
        "id",
        "title",
        "outcome_definition",
        "denominator",
        "geography",
        "start_date",
        "deadline",
        "evaluator",
        "evidence_standard",
    )
    return {k: event.get(k) for k in keys}


def lock_version(event: dict[str, Any], prior: list[dict[str, Any]], draft: dict[str, Any]) -> dict[str, Any]:
    if event.get("start_date") and event.get("deadline") and event["deadline"] < event["start_date"]:
        raise LedgerError("deadline precedes start date")
    number = len(prior) + 1
    prev_hash = prior[-1]["version_hash"] if prior else None
    payload = version_payload(event, {**draft, "version_number": number, "previous_version_hash": prev_hash})
    return {**payload, "version_hash": content_hash(payload)}


def verify_chain(event: dict[str, Any], versions: list[dict[str, Any]]) -> dict[str, Any]:
    prev = None
    for i, v in enumerate(versions, start=1):
        payload = {k: v.get(k) for k in v if k != "version_hash" and k != "id"}
        recomputed = content_hash(payload)
        if v["version_number"] != i or v.get("previous_version_hash") != prev or recomputed != v["version_hash"]:
            return {"valid": False, "broken_at": i}
        prev = v["version_hash"]
    return {"valid": True, "broken_at": None}


def forecast_state(event: dict[str, Any], outcomes: list[dict[str, Any]], today: str) -> str:
    if outcomes:
        return outcomes[-1]["status"]
    if event.get("deadline") and today > event["deadline"]:
        return "MISSING"
    return "PENDING"


def brier_score(pairs: list[tuple[float, int]]) -> float:
    """Engineering check on labeled synthetic fixtures only; never marketed as real-world accuracy."""
    if not pairs:
        raise LedgerError("no pairs")
    return sum((p - o) ** 2 for p, o in pairs) / len(pairs)


def log_loss(pairs: list[tuple[float, int]], eps: float = 1e-12) -> float:
    import math

    if not pairs:
        raise LedgerError("no pairs")
    total = 0.0
    for p, o in pairs:
        p = min(max(p, eps), 1 - eps)
        total += -(o * math.log(p) + (1 - o) * math.log(1 - p))
    return total / len(pairs)
