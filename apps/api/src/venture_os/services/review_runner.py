"""Review orchestration: freeze a bundle, ask role-separated reviewers sequentially, audit, and save."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from ..providers.llm import ProviderOutputInvalid, ProviderUnavailable, StructuredLLM
from ..schemas.review import ReviewOutput
from .canonical import content_hash
from .review import MAX_ROUNDS

ROLE_PROMPTS = {
    "market": "You are an independent market analyst. For each claim, judge whether the cited evidence supports it.",
    "finance": "You are an independent finance and risk analyst. Judge each claim strictly on the evidence, focusing on pricing, cost and affordability.",
    "skeptic": "You are a skeptic. Look for contradictions, unverified assumptions, stale data and unsupported causal claims. Do not repeat other reviews.",
}
MAX_RETRIES = 2


def freeze_bundle(venture: dict[str, Any], evidence: list[dict[str, Any]]) -> dict[str, Any]:
    claims = [
        {
            "id": c["id"],
            "text": c["text"],
            "state": c["state"],
            "evidence_ids": c.get("evidence_ids") or [],
            "material": bool(c.get("material")),
            "critical": bool(c.get("critical")),
            "weight": c.get("weight", 1),
        }
        for c in venture["claims"]
    ]
    wanted = {e for c in claims for e in c["evidence_ids"]}
    ev = [
        {k: e.get(k) for k in ("id", "source_id", "snapshot_id", "locator", "excerpt", "period", "geography")}
        for e in evidence
        if e["id"] in wanted
    ]
    return {"claims": claims, "evidence": ev}


def _task(bundle: dict[str, Any], challenge: list[dict[str, Any]] | None) -> str:
    lines = [
        "Return a verdict for each claim you can assess: SUPPORTED, NOT_SUPPORTED, CONTESTED or UNCLEAR.",
        "SUPPORTED requires citing at least one evidence ID linked to that claim in the bundle.",
        "Claims in state HYPOTHESIS are untested assumptions; say UNCLEAR unless evidence contradicts them.",
        f"Claims: {[{'id': c['id'], 'text': c['text'], 'state': c['state'], 'evidence_ids': c['evidence_ids']} for c in bundle['claims']]}",
    ]
    if challenge:
        lines.append(f"Challenge round: reviewers disagreed on these claims; re-examine only the evidence: {challenge}")
    return "\n".join(lines)


def run_reviewer(
    role: str,
    provider: StructuredLLM | None,
    bundle: dict[str, Any],
    challenge: list[dict] | None,
    unavailable_reason: str | None = None,
) -> dict[str, Any]:
    if provider is None:
        return {
            "role": role,
            "family": "none",
            "model_id": "",
            "runtime": "none",
            "available": False,
            "unavailable_reason": unavailable_reason or "no provider configured for this role",
            "raw_output": None,
            "meta": None,
        }
    av = provider.availability()
    if not av.get("available"):
        return {
            "role": role,
            "family": av.get("family", "unknown"),
            "model_id": getattr(provider, "model", ""),
            "runtime": provider.name,
            "available": False,
            "unavailable_reason": av.get("reason"),
            "raw_output": None,
            "meta": None,
        }
    errors: list[str] = []
    for _attempt in range(MAX_RETRIES + 1):
        try:
            out, meta = provider.generate_structured(
                task=_task(bundle, challenge),
                schema=ReviewOutput,
                evidence_bundle=bundle["evidence"],
                system_role=ROLE_PROMPTS[role],
                max_tokens=1200,
                temperature=0.1,
            )
            assert isinstance(out, ReviewOutput)
            return {
                "role": role,
                "family": meta.family,
                "model_id": meta.model_id,
                "runtime": meta.runtime,
                "available": True,
                "unavailable_reason": None,
                "raw_output": out.model_dump(),
                "meta": {**asdict(meta), "retries": len(errors), "schema_errors": errors + meta.schema_errors},
            }
        except ProviderOutputInvalid as exc:
            errors.append(str(exc))
            continue
        except ProviderUnavailable as exc:
            return {
                "role": role,
                "family": av.get("family", "unknown"),
                "model_id": getattr(provider, "model", ""),
                "runtime": provider.name,
                "available": False,
                "unavailable_reason": str(exc),
                "raw_output": None,
                "meta": None,
            }
    return {
        "role": role,
        "family": av.get("family", "unknown"),
        "model_id": getattr(provider, "model", ""),
        "runtime": provider.name,
        "available": False,
        "unavailable_reason": f"output failed schema validation after {MAX_RETRIES + 1} attempts",
        "raw_output": None,
        "meta": {"schema_errors": errors},
    }


def run_round(
    venture: dict[str, Any],
    evidence: list[dict[str, Any]],
    providers: dict[str, StructuredLLM | None],
    reasons: dict[str, str],
    prior_rounds: list[dict[str, Any]],
    prior_metrics: dict[str, Any] | None,
    round_id: str,
    created_at: str,
) -> dict[str, Any]:
    number = len(prior_rounds) + 1
    bundle = freeze_bundle(venture, evidence)
    challenge = None
    if prior_metrics:
        challenge = [c for c in prior_metrics.get("claims", []) if c["status"] in ("DISAGREED", "CRITICAL_CONTESTED")]
    reviewers = [
        run_reviewer(role, providers.get(role), bundle, challenge, reasons.get(role))
        for role in ("market", "finance", "skeptic")
    ]
    kind = (
        "RECORDED"
        if any(r["available"] and r["runtime"] not in ("fixture",) for r in reviewers)
        else "FIXTURE_RUN"
        if any(r["available"] for r in reviewers)
        else "NO_REVIEWERS"
    )
    return {
        "id": round_id,
        "venture_id": venture["id"],
        "round": number,
        "created_at": created_at,
        "fixture_kind": kind,
        "fixture_note": "Captured live model outputs"
        if kind == "RECORDED"
        else "No live model produced these verdicts",
        "bundle_hash": content_hash(bundle),
        "bundle": bundle,
        "reviewers": reviewers,
        "max_rounds": MAX_ROUNDS,
        "challenge_claims": [c["claim_id"] for c in challenge or []],
    }
