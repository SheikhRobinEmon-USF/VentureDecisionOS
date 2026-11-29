"""Deterministic claim verification (PRD section 6, guide section 7).

A model or a person may *propose* a claim with a quotation. Code decides the verification state:
the quote must exist in the immutable snapshot, numbers must match the quote, and the stated year
and geography must agree with the snapshot metadata. Causal language needs causal support.
"""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation
from typing import Any

CLAIM_KINDS = (
    "OBSERVED",
    "OFFICIAL_STATISTIC",
    "DOCUMENTED_FACT",
    "DERIVED_ESTIMATE",
    "HYPOTHESIS",
    "CONTRADICTED",
    "UNVERIFIED",
)
VERIFICATION_STATES = ("VERIFIED", "UNVERIFIED", "CONTRADICTED", "MISSING", "HYPOTHESIS", "ESTIMATED")
CAUSAL_MARKERS = ("because", "causes", "caused by", "leads to", "drives", "results in", "due to")
_WS = re.compile(r"\s+")
_NUM = re.compile(r"-?\d[\d,]*(?:\.\d+)?")


def normalize_text(text: str) -> str:
    return _WS.sub(" ", text.replace(" ", " ")).strip().lower()


def numbers_in(text: str) -> list[Decimal]:
    out = []
    for m in _NUM.findall(text):
        try:
            out.append(Decimal(m.replace(",", "")))
        except InvalidOperation:
            continue
    return out


def _number_matches(value: Decimal, candidates: list[Decimal]) -> bool:
    for c in candidates:
        if c == value:
            return True
        # allow a quote that rounds the value at its own precision, e.g. 121.92 vs 121.920836
        exp = c.as_tuple().exponent
        if isinstance(exp, int) and exp < 0 and value.quantize(Decimal(1).scaleb(exp)) == c:
            return True
        if isinstance(exp, int) and exp == 0 and value.quantize(Decimal(1)) == c:
            return True
        # allow a claim that rounds the source value at the claim's precision, e.g. claim 121.92 vs source 121.9208
        vexp = value.as_tuple().exponent
        if isinstance(vexp, int) and vexp <= 0 and c.quantize(Decimal(1).scaleb(vexp)) == value:
            return True
    return False


def verify_claim(claim: dict[str, Any], snapshot: dict[str, Any] | None) -> dict[str, Any]:
    """Return {state, kind, reasons[]} for a proposed claim against its snapshot.

    claim keys: text, kind, quote, metric_value, metric_unit, period, geography
    snapshot keys: text, reporting_period, geography, status
    """
    reasons: list[str] = []
    kind = claim.get("kind", "UNVERIFIED")
    if kind == "HYPOTHESIS":
        return {"state": "HYPOTHESIS", "kind": "HYPOTHESIS", "reasons": ["labeled hypothesis; not evidence"]}
    if kind == "DERIVED_ESTIMATE":
        derivation = claim.get("derivation")
        if not derivation or not derivation.get("formula"):
            return {"state": "UNVERIFIED", "kind": "UNVERIFIED", "reasons": ["estimate has no derivation"]}
        weak = [i.get("label") for i in derivation.get("inputs", []) if i.get("state") not in ("VERIFIED", "ESTIMATED")]
        if weak:
            return {
                "state": "HYPOTHESIS",
                "kind": "DERIVED_ESTIMATE",
                "reasons": [f"derivation depends on unverified inputs: {', '.join(map(str, weak))}"],
            }
        return {"state": "ESTIMATED", "kind": kind, "reasons": ["deterministic derivation from verified inputs"]}
    if snapshot is None:
        return {"state": "MISSING", "kind": "UNVERIFIED", "reasons": ["no source snapshot is linked"]}
    if snapshot.get("status") not in (None, "OK"):
        return {
            "state": "UNVERIFIED",
            "kind": "UNVERIFIED",
            "reasons": [f"source snapshot status is {snapshot.get('status')}; nothing can be verified from it"],
        }
    quote = claim.get("quote") or ""
    if not quote.strip():
        return {"state": "UNVERIFIED", "kind": "UNVERIFIED", "reasons": ["no quotation supplied"]}
    body = normalize_text(snapshot.get("text") or "")
    nq = normalize_text(quote)
    if nq not in body:
        return {"state": "UNVERIFIED", "kind": "UNVERIFIED", "reasons": ["quotation not found in snapshot"]}
    reasons.append("quotation found in immutable snapshot")
    value = claim.get("metric_value")
    if value not in (None, ""):
        try:
            dv = Decimal(str(value))
        except InvalidOperation:
            return {"state": "UNVERIFIED", "kind": "UNVERIFIED", "reasons": ["metric value is not numeric"]}
        if not _number_matches(dv, numbers_in(quote)):
            return {
                "state": "UNVERIFIED",
                "kind": "UNVERIFIED",
                "reasons": [*reasons, "metric value does not appear in the quotation"],
            }
        reasons.append("metric value matches quotation")
        if not claim.get("metric_unit"):
            return {"state": "UNVERIFIED", "kind": "UNVERIFIED", "reasons": [*reasons, "metric has no unit"]}
    period = claim.get("period")
    snap_period = snapshot.get("reporting_period")
    if period and snap_period and str(period) not in str(snap_period) and str(period) not in quote:
        return {
            "state": "UNVERIFIED",
            "kind": "UNVERIFIED",
            "reasons": [*reasons, f"claim period {period} does not match source period {snap_period}"],
        }
    geo = claim.get("geography")
    snap_geo = snapshot.get("geography")
    if geo and snap_geo and snap_geo != "GLOBAL" and geo not in str(snap_geo).split(","):
        return {
            "state": "UNVERIFIED",
            "kind": "UNVERIFIED",
            "reasons": [*reasons, f"claim geography {geo} not covered by source ({snap_geo})"],
        }
    text = normalize_text(claim.get("text") or "")
    if any(m in text for m in CAUSAL_MARKERS) and not any(m in nq for m in CAUSAL_MARKERS):
        return {
            "state": "UNVERIFIED",
            "kind": "UNVERIFIED",
            "reasons": [*reasons, "claim asserts causation that the quotation does not state"],
        }
    final_kind = kind if kind in ("OFFICIAL_STATISTIC", "DOCUMENTED_FACT", "OBSERVED") else "DOCUMENTED_FACT"
    return {"state": "VERIFIED", "kind": final_kind, "reasons": reasons}


def detect_contradictions(claims: list[dict[str, Any]], tolerance: Decimal = Decimal("0.05")) -> list[dict]:
    """Compare claims on the same metric_key, period and geography. Different periods are not contradictions."""
    groups: dict[tuple, list[dict]] = {}
    for c in claims:
        if c.get("metric_key") and c.get("metric_value") not in (None, "") and c.get("state") == "VERIFIED":
            groups.setdefault((c["metric_key"], str(c.get("period")), c.get("geography")), []).append(c)
    out = []
    for key, items in groups.items():
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                a, b = Decimal(str(items[i]["metric_value"])), Decimal(str(items[j]["metric_value"]))
                base = max(abs(a), abs(b))
                if base == 0:
                    continue
                if abs(a - b) / base > tolerance:
                    out.append(
                        {
                            "metric_key": key[0],
                            "period": key[1],
                            "geography": key[2],
                            "claim_ids": [items[i]["id"], items[j]["id"]],
                            "values": [str(a), str(b)],
                            "explanation": "same metric, period and geography differ by more than tolerance",
                        }
                    )
    return out
