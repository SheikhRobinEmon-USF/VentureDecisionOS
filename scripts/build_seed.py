"""Build the pinned seed dataset for the three fictional demo ventures.

Run: uv run --project apps/api python scripts/build_seed.py

Rules this file follows (PRD section 4):
* Venture organizations, internal assumptions and reviewer traces are fictional and labeled.
* The only external statistics are World Bank observations read from the pinned real snapshot
  packages/fixtures/sources/worldbank_wdi_us_bd.json. Claim quotes are lines of that snapshot text.
* Verification states are computed by venture_os.services.evidence, never typed by hand.
* ClinicFlow's named competitors are contextual vendor observations. Other competitors are mock archetypes.
* Reviewer traces are AUTHORED_SYNTHETIC fixtures. No model generated them; they demonstrate the audit.
"""

from __future__ import annotations

import json
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api/src"))

from venture_os.providers.worldbank import observation_line
from venture_os.services.canonical import content_hash
from venture_os.services.evidence import detect_contradictions, verify_claim
from venture_os.services.forecasts import lock_version

SEED_TIME = "2026-11-29T12:00:00+00:00"
WDI = json.loads((ROOT / "packages/fixtures/sources/worldbank_wdi_us_bd.json").read_text())
SNAP_ID = WDI["snapshot_id"]
WDI_SNAPSHOT = {
    "id": SNAP_ID,
    "source_id": WDI["source_id"],
    "status": "OK",
    "text": WDI["text"],
    "geography": "US,BD",
    "reporting_period": ",".join(sorted({o["period"] for o in WDI["observations"]})),
    **{k: WDI[k] for k in ("retrieved_at", "raw_sha256", "text_sha256", "publisher", "license", "transformation")},
}
VENDORS = json.loads((ROOT / "packages/fixtures/sources/clinicflow_vendors.json").read_text())
VENDOR_SOURCES = {v["source_id"]: v for v in VENDORS}
SNAPSHOTS = {
    SNAP_ID: WDI_SNAPSHOT,
    **{
        v["snapshot_id"]: {
            "id": v["snapshot_id"],
            "reporting_period": "",
            **{
                k: v[k]
                for k in (
                    "source_id",
                    "status",
                    "text",
                    "geography",
                    "retrieved_at",
                    "raw_sha256",
                    "text_sha256",
                    "publisher",
                    "license",
                    "transformation",
                )
            },
        }
        for v in VENDORS
        if v["snapshot_id"] and v["text"]
    },
}


def obs(code: str, country: str) -> dict:
    return next(o for o in WDI["observations"] if o["indicator"] == code and o["country"] == country)


def ev_id(code: str, country: str) -> str:
    return f"ev-wdi-{code}-{country}"


EVIDENCE = [
    {
        "id": ev_id(o["indicator"], o["country"]),
        "source_id": WDI["source_id"],
        "snapshot_id": SNAP_ID,
        "locator": f"indicator={o['indicator']};country={o['iso3']};date={o['period']}",
        "excerpt": observation_line(o),
        "url": o["url"],
        "human_url": o["human_url"],
        "period": o["period"],
        "geography": o["country"],
        "value": o["value"],
        "unit": o["unit"],
        "indicator": o["indicator"],
        "indicator_name": o["indicator_name"],
        "category": o["category"],
        "source_last_updated": o["source_last_updated"],
    }
    for o in WDI["observations"]
]

SOURCES = [
    {
        "id": WDI["source_id"],
        "publisher": WDI["publisher"],
        "title": "World Development Indicators via Indicators API v2",
        "url": "https://data.worldbank.org/",
        "kind": "OFFICIAL_API",
        "license": WDI["license"],
        "status": "OK",
        "snapshot_id": SNAP_ID,
        "retrieved_at": WDI["retrieved_at"],
        "raw_sha256": WDI["raw_sha256"],
        "text_sha256": WDI["text_sha256"],
        "transformation": WDI["transformation"],
        "label": "SOURCED",
    }
]


def official(cid: str, venture: str, code: str, country: str, text: str, *, material=True, critical=False, weight=1):
    o = obs(code, country)
    return {
        "id": cid,
        "venture_id": venture,
        "text": text,
        "kind": "OFFICIAL_STATISTIC",
        "quote": observation_line(o),
        "source_ids": [WDI["source_id"]],
        "evidence_ids": [ev_id(code, country)],
        "snapshot_id": SNAP_ID,
        "metric_key": code,
        "metric_value": o["value"],
        "metric_unit": o["unit"],
        "period": o["period"],
        "geography": country,
        "material": material,
        "critical": critical,
        "weight": weight,
        "author": "seed:worldbank-adapter",
        "label": "SOURCED",
    }


def hyp(cid: str, venture: str, text: str, geo: str, *, material=True, critical=False, weight=1, needs=""):
    return {
        "id": cid,
        "venture_id": venture,
        "text": text,
        "kind": "HYPOTHESIS",
        "quote": None,
        "source_ids": [],
        "evidence_ids": [],
        "geography": geo,
        "material": material,
        "critical": critical,
        "weight": weight,
        "author": "seed:fictional-founder",
        "label": "SIMULATED",
        "evidence_needed": needs,
    }


def unverified(cid: str, venture: str, text: str, geo: str, source_id: str, reason_label: str, **kw):
    return {
        "id": cid,
        "venture_id": venture,
        "text": text,
        "kind": "DOCUMENTED_FACT",
        "quote": None,
        "source_ids": [source_id],
        "evidence_ids": [],
        "geography": geo,
        "material": kw.get("material", True),
        "critical": kw.get("critical", False),
        "weight": kw.get("weight", 1),
        "author": "seed:fictional-founder",
        "label": reason_label,
    }


def derived(
    cid: str,
    venture: str,
    text: str,
    geo: str,
    formula: str,
    inputs: list[dict],
    value: str,
    unit: str,
    period: str,
    **kw,
):
    return {
        "id": cid,
        "venture_id": venture,
        "text": text,
        "kind": "DERIVED_ESTIMATE",
        "quote": None,
        "source_ids": sorted({s for i in inputs for s in i.get("source_ids", [])}),
        "evidence_ids": sorted({e for i in inputs for e in i.get("evidence_ids", [])}),
        "geography": geo,
        "metric_value": value,
        "metric_unit": unit,
        "period": period,
        "derivation": {"formula": formula, "inputs": inputs},
        "material": kw.get("material", True),
        "critical": kw.get("critical", False),
        "weight": kw.get("weight", 1),
        "author": "seed:deterministic-calculator",
        "label": "DERIVED",
    }


REGISTRY: dict[str, dict] = {}


def finalize_claims(claims: list[dict]) -> list[dict]:
    REGISTRY.update({c["id"]: c for c in claims})
    by_id = REGISTRY
    for c in claims:
        snap = SNAPSHOTS.get(c.get("snapshot_id"))
        vendor = VENDOR_SOURCES.get(next(iter(c["source_ids"]), None))
        verification_input = snap
        if c["kind"] == "DOCUMENTED_FACT" and not c.get("quote") and not c.get("snapshot_id"):
            verification_input = {"status": vendor["status"] if vendor else "NOT_COLLECTED", "text": ""}
        if c["kind"] == "DERIVED_ESTIMATE":
            for i in c["derivation"]["inputs"]:
                if i.get("claim_id") and "state" in by_id[i["claim_id"]]:
                    i["state"] = by_id[i["claim_id"]]["state"]
                elif i.get("claim_id") and "state" not in i:
                    i["state"] = "PENDING"
        r = verify_claim(c, verification_input)
        c["state"] = r["state"]
        c["verification_reasons"] = r["reasons"]
        c.setdefault("research_run", "run-seed-0001")
        c.setdefault("version", 1)
        c["retrieved_at"] = (snap or vendor or {}).get("retrieved_at")
        c["snapshot_hash"] = (snap or {}).get("text_sha256")
    return claims


def contradict(claim: dict, against: dict, explanation: str) -> None:
    claim["state"] = "CONTRADICTED"
    claim["kind"] = "CONTRADICTED"
    claim["conflicts"] = [{"claim_id": against["id"], "explanation": explanation}]
    claim["verification_reasons"] = [explanation]


def fx_input(country: str) -> dict:
    o = obs("PA.NUS.FCRF", country)
    return {
        "usd_to_local": o["value"],
        "rate_date": f"{o['period']} annual average",
        "source_id": ev_id("PA.NUS.FCRF", country),
    }


def scenario(sid: str, name: str, inputs: dict, note: str) -> dict:
    return {
        "id": sid,
        "name": name,
        "version": 1,
        "created_at": SEED_TIME,
        "created_by": "seed",
        "label": "SIMULATED",
        "note": note,
        "inputs": {"frequency": "monthly", **inputs},
    }


def archetypes(venture: str, items: list[tuple[str, str, str, str]]) -> list[dict]:
    return [
        {
            "id": f"{venture}-comp-{i + 1}",
            "name": f"Mock archetype {chr(65 + i)}: {name}",
            "label": "MOCK_ARCHETYPE",
            "positioning": pos,
            "strengths": strengths,
            "weaknesses": weak,
            "pricing": "Not collected. No competitor pricing is shown until an official pricing page is snapshotted.",
            "claim_ids": [],
        }
        for i, (name, pos, strengths, weak) in enumerate(items)
    ]


def forecast(venture: str, event: dict, rationale: str, probability: str | None, assumptions: list[str]) -> dict:
    v1 = lock_version(
        event,
        [],
        {
            "locked_at": SEED_TIME,
            "created_by": "seed:fictional-founder",
            "evidence_snapshot_id": SNAP_ID,
            "assumptions": assumptions,
            "probability": probability,
            "confidence_label": "LOW",
            "rationale": rationale,
        },
    )
    return {"event": event, "versions": [v1], "outcomes": []}


def review_round(venture: str, claims: list[dict], number: int, reviewers: list[dict]) -> dict:
    bundle = {
        "claims": [
            {
                "id": c["id"],
                "text": c["text"],
                "state": c["state"],
                "evidence_ids": c["evidence_ids"],
                "material": c["material"],
                "critical": c["critical"],
                "weight": c["weight"],
            }
            for c in claims
        ],
        "evidence": [e for e in EVIDENCE if any(e["id"] in c["evidence_ids"] for c in claims)],
    }
    return {
        "id": f"{venture}-review-r{number}",
        "venture_id": venture,
        "round": number,
        "created_at": SEED_TIME,
        "fixture_kind": "AUTHORED_SYNTHETIC",
        "fixture_note": "Authored example traces. No language model produced these verdicts. They exist to demonstrate auditing, agreement and dissent display.",
        "bundle_hash": content_hash(bundle),
        "bundle": bundle,
        "reviewers": reviewers,
    }


def rv(role: str, family: str, verdicts: list[tuple[str, str, list[str], str]], available=True, reason=None) -> dict:
    return {
        "role": role,
        "family": family,
        "model_id": f"fixture:{family}:{role}",
        "runtime": "fixture",
        "available": available,
        "unavailable_reason": reason,
        "raw_output": {
            "verdicts": [{"claim_id": c, "verdict": v, "evidence_ids": e, "rationale": r} for c, v, e, r in verdicts]
        },
    }


# ---------------------------------------------------------------- V1 ClinicFlow (US)
V1 = "clinicflow"
c1 = [
    official(
        "cf-c01",
        V1,
        "SP.POP.TOTL",
        "US",
        "The United States had a total population of about 341.8 million in 2025.",
        material=False,
    ),
    official(
        "cf-c02", V1, "IT.NET.USER.ZS", "US", "About 94.7% of the US population used the Internet in 2024.", weight=1
    ),
    official(
        "cf-c03",
        V1,
        "NY.GDP.PCAP.CD",
        "US",
        "US GDP per capita was about USD 90,027 (current US$) in 2025.",
        material=False,
    ),
    hyp(
        "cf-c04",
        V1,
        "Independent dental clinics lose meaningful front-desk time to phone scheduling and rescheduling.",
        "US",
        critical=True,
        weight=3,
        needs="Direct observation or published time-use study for US dental front desks",
    ),
    hyp(
        "cf-c05",
        V1,
        "A focused scheduling tool can coexist with incumbent practice-management suites instead of replacing them.",
        "US",
        critical=True,
        weight=3,
        needs="Integration feasibility check and buyer evidence",
    ),
    hyp(
        "cf-c06",
        V1,
        "Clinics would pay USD 149 per location per month for no-show reduction (simulated price).",
        "US",
        critical=True,
        weight=3,
        needs="Accepted paid pilot offers",
    ),
    hyp(
        "cf-c07",
        V1,
        "Customer acquisition cost of USD 900 per clinic through specialist channels (simulated).",
        "US",
        weight=2,
        needs="Observed channel cost",
    ),
    unverified(
        "cf-c08",
        V1,
        "There are roughly 200,000 dental practices in the US.",
        "US",
        "src-cf-missing-census",
        "UNVERIFIED",
        weight=2,
    ),
    hyp(
        "cf-c09",
        V1,
        "Monthly logo churn of 2.5% is achievable for a focused workflow tool (simulated).",
        "US",
        weight=2,
        needs="Observed retention cohort",
    ),
    hyp(
        "cf-c10",
        V1,
        "Outdated internal planning memo: assume the US population is about 300 million.",
        "US",
        material=True,
        weight=1,
    ),
]
c1.append(
    derived(
        "cf-c11",
        V1,
        "Illustrative serviceable revenue pool = eligible clinics x USD 149 x 12 x 5% adoption. Remains a hypothesis because its inputs are unverified.",
        "US",
        "eligible_clinics * monthly_price * 12 * adoption",
        [
            {"label": "eligible clinics (unverified count)", "claim_id": "cf-c08", "value": "200000"},
            {"label": "monthly price (simulated)", "claim_id": "cf-c06", "value": "149"},
            {"label": "adoption scenario", "value": "0.05", "state": "HYPOTHESIS"},
        ],
        str(Decimal(200000) * Decimal(149) * 12 * Decimal("0.05")),
        "USD per year",
        "illustrative",
        weight=2,
    )
)
c1 = finalize_claims(c1[:10]) + finalize_claims(c1[10:])
contradict(
    c1[9],
    c1[0],
    "Contradicted by World Bank 2025 total population (341,784,857). Same metric, same geography; the memo is outdated.",
)
c1[9]["metric_key"] = "SP.POP.TOTL"
c1[9]["metric_value"] = "300000000"
c1[9]["period"] = "2025"
SRC1 = [
    {
        "id": "src-cf-missing-census",
        "publisher": "U.S. Census Bureau (County Business Patterns, NAICS 621210)",
        "title": "Offices of dentists establishment counts",
        "url": "https://www.census.gov/programs-surveys/cbp.html",
        "kind": "OFFICIAL_DATASET",
        "license": "Public domain (U.S. Government work)",
        "status": "NOT_COLLECTED",
        "status_reason": "Adapter not yet configured and census.gov is not reachable from the seed build environment. No figure is inferred.",
        "snapshot_id": None,
        "retrieved_at": None,
        "label": "MISSING",
    }
]

# ---------------------------------------------------------------- V2 Shonar Budget (BD)
V2 = "shonar-budget"
fx_bd = obs("PA.NUS.FCRF", "BD")
c2 = [
    official(
        "sb-c01",
        V2,
        "FX.OWN.TOTL.ZS",
        "BD",
        "About 43.3% of people aged 15+ in Bangladesh had an account at a financial institution or mobile-money provider in 2024.",
        critical=True,
        weight=3,
    ),
    official(
        "sb-c02",
        V2,
        "IT.NET.USER.ZS",
        "BD",
        "About 53.4% of Bangladesh's population used the Internet in 2024.",
        critical=True,
        weight=2,
    ),
    official(
        "sb-c03",
        V2,
        "SP.POP.TOTL",
        "BD",
        "Bangladesh had a total population of about 175.7 million in 2025.",
        material=False,
    ),
    official(
        "sb-c04",
        V2,
        "PA.NUS.FCRF",
        "BD",
        "The 2025 average official exchange rate was about 121.92 BDT per USD.",
        weight=1,
    ),
    official(
        "sb-c05",
        V2,
        "PA.NUS.PRVT.PP",
        "BD",
        "The 2025 household-consumption PPP conversion factor for Bangladesh was about 34.94 BDT per international dollar.",
        material=False,
    ),
    hyp(
        "sb-c06",
        V2,
        "Mobile-money users want a budgeting assistant that reads manually entered transactions (no account integration).",
        "BD",
        critical=True,
        weight=3,
        needs="Usability sessions and observed retention",
    ),
    hyp(
        "sb-c07",
        V2,
        "Users will pay BDT 99 per month for premium budgeting features (simulated).",
        "BD",
        critical=True,
        weight=3,
        needs="Observed paid conversions",
    ),
    hyp(
        "sb-c08",
        V2,
        "Monthly churn for a consumer budgeting app will be about 8% (simulated).",
        "BD",
        weight=2,
        needs="Observed cohort retention",
    ),
    hyp(
        "sb-c09",
        V2,
        "Founder note: more than 60% of adults in Bangladesh already hold a financial or mobile-money account.",
        "BD",
        weight=2,
    ),
    hyp(
        "sb-c10",
        V2,
        "Distribution through mobile-money agent networks is feasible without a formal partnership.",
        "BD",
        critical=True,
        weight=2,
        needs="Partner terms and legal review",
    ),
]
c2 = finalize_claims(c2)
contradict(
    c2[8],
    c2[0],
    "Contradicted by World Bank Findex-based indicator: 43.28% for 2024 (ages 15+). Same population and geography.",
)
c2[8]["metric_key"] = "FX.OWN.TOTL.ZS"
c2[8]["metric_value"] = "60"
c2[8]["period"] = "2024"
usd_99 = (Decimal(99) / Decimal(fx_bd["value"])).quantize(Decimal("0.01"))
c2 += finalize_claims(
    [
        derived(
            "sb-c11",
            V2,
            f"A BDT 99 monthly price converts to about USD {usd_99} at the 2025 average official rate (nominal FX, not PPP).",
            "BD",
            "price_bdt / usd_to_bdt",
            [
                {
                    "label": "price (simulated input, not a claim of willingness to pay)",
                    "value": "99",
                    "state": "VERIFIED",
                    "note": "arithmetic input only",
                },
                {
                    "label": "official FX 2025",
                    "claim_id": "sb-c04",
                    "value": fx_bd["value"],
                    "state": "VERIFIED",
                    "evidence_ids": [ev_id("PA.NUS.FCRF", "BD")],
                    "source_ids": [WDI["source_id"]],
                },
            ],
            str(usd_99),
            "USD per month",
            fx_bd["period"],
            material=False,
        )
    ]
)
SRC2 = [
    {
        "id": "src-sb-bb-guidelines",
        "publisher": "Bangladesh Bank",
        "title": "Mobile financial services regulations (to be reviewed)",
        "url": "https://www.bb.org.bd/",
        "kind": "OFFICIAL_DOCUMENT",
        "license": "Reuse terms not yet reviewed",
        "status": "NOT_COLLECTED",
        "status_reason": "Reuse terms have not been reviewed and the host is not allowlisted. Listed as a gap, not evidence.",
        "snapshot_id": None,
        "retrieved_at": None,
        "label": "MISSING",
    }
]

# ---------------------------------------------------------------- V3 AuditBridge (US + BD)
V3 = "auditbridge"
usd_49_bdt = (Decimal(49) * Decimal(fx_bd["value"])).quantize(Decimal("0.01"))
c3 = [
    official(
        "ab-c01",
        V3,
        "PA.NUS.FCRF",
        "BD",
        "The 2025 average official exchange rate was about 121.92 BDT per USD.",
        weight=2,
    ),
    official(
        "ab-c02",
        V3,
        "PA.NUS.PPP",
        "BD",
        "The 2025 GDP PPP conversion factor for Bangladesh was about 30.92 BDT per international dollar.",
        material=False,
    ),
    official(
        "ab-c03",
        V3,
        "NY.GNP.PCAP.PP.CD",
        "BD",
        "Bangladesh GNI per capita (PPP, current international $) was 10,710 in 2025.",
        material=False,
    ),
    official(
        "ab-c04",
        V3,
        "NY.GNP.PCAP.PP.CD",
        "US",
        "US GNI per capita (PPP, current international $) was 89,490 in 2025.",
        material=False,
    ),
    official(
        "ab-c05",
        V3,
        "IT.NET.USER.ZS",
        "BD",
        "About 53.4% of Bangladesh's population used the Internet in 2024.",
        weight=1,
    ),
    hyp(
        "ab-c06",
        V3,
        "Buyers in export-oriented supply chains spend significant staff time chasing supplier compliance documents.",
        "BD",
        critical=True,
        weight=3,
        needs="Observed workflow timing with buyer teams",
    ),
    hyp(
        "ab-c07",
        V3,
        "US mid-size importers will pay USD 49 per supplier per month for document tracking (simulated).",
        "US",
        critical=True,
        weight=3,
        needs="Accepted pilot offers",
    ),
    hyp(
        "ab-c08",
        V3,
        "Bangladesh suppliers will not pay; buyers fund the seat (simulated procurement assumption).",
        "BD",
        critical=True,
        weight=2,
        needs="Procurement interviews are out of scope; needs documented buyer budget evidence",
    ),
    unverified(
        "ab-c09",
        V3,
        "Supplier-document compliance obligations for US importers are increasing.",
        "US",
        "src-ab-missing-regulation",
        "UNVERIFIED",
        weight=2,
    ),
    hyp(
        "ab-c10",
        V3,
        "Cloud and support costs scale roughly with active suppliers, with a support hire every 120 accounts (simulated).",
        "US",
        weight=1,
    ),
    hyp(
        "ab-c11",
        V3,
        "Because Bangladesh has lower price levels, a BD price can be set from PPP alone.",
        "BD",
        material=True,
        weight=1,
    ),
]
c3 = finalize_claims(c3)
c3[10]["verification_reasons"] = [
    "Methodology error flagged: PPP compares price levels; it cannot substitute for buyer procurement budgets (PRD section 7)."
]
c3 += finalize_claims(
    [
        derived(
            "ab-c12",
            V3,
            f"A USD 49 seat equals about BDT {usd_49_bdt} at the 2025 average official rate (nominal billing conversion).",
            "BD",
            "price_usd * usd_to_bdt",
            [
                {
                    "label": "seat price (simulated input)",
                    "value": "49",
                    "state": "VERIFIED",
                    "note": "arithmetic input only",
                },
                {
                    "label": "official FX 2025",
                    "claim_id": "ab-c01",
                    "value": fx_bd["value"],
                    "state": "VERIFIED",
                    "evidence_ids": [ev_id("PA.NUS.FCRF", "BD")],
                    "source_ids": [WDI["source_id"]],
                },
            ],
            str(usd_49_bdt),
            "BDT per month",
            fx_bd["period"],
            weight=1,
        )
    ]
)
SRC3 = [
    {
        "id": "src-ab-missing-regulation",
        "publisher": "Not yet identified",
        "title": "Primary regulatory source for supplier-document obligations",
        "url": None,
        "kind": "MISSING",
        "license": None,
        "status": "NOT_COLLECTED",
        "status_reason": "No primary source identified. The claim stays UNVERIFIED; absence of a source is not evidence either way.",
        "snapshot_id": None,
        "retrieved_at": None,
        "label": "MISSING",
    }
]

ALL_CLAIMS = c1 + c2 + c3
CONTRADICTIONS = detect_contradictions(ALL_CLAIMS)


def venture(
    vid,
    name,
    idea,
    industry,
    problem,
    buyer,
    countries,
    primary,
    stage,
    budget,
    constraints,
    claims,
    sources,
    competitors,
    segments,
    swot,
    market_model,
    scenarios,
    experiments,
    fc,
    answers,
    flags,
    reviews,
):
    return {
        "id": vid,
        "name": name,
        "label": "SEEDED_FICTIONAL",
        "fictional_note": f"{name} is a fictional venture. Internal assumptions are simulated unless a claim shows a source.",
        "idea": idea,
        "industry": industry,
        "problem": problem,
        "buyer": buyer,
        "countries": countries,
        "primary_country": primary,
        "stage": stage,
        "budget": budget,
        "constraints": constraints,
        "created_at": SEED_TIME,
        "claims": claims,
        "sources": SOURCES + sources,
        "competitors": competitors,
        "segments": segments,
        "swot": swot,
        "market_model": market_model,
        "scenarios": scenarios,
        "experiments": experiments,
        "forecasts": [fc],
        "rubric_answers": answers,
        "flags": flags,
        "review_rounds": reviews,
        "stage_threshold": "70",
        "research_runs": [
            {
                "id": "run-seed-0001",
                "status": "SUCCEEDED",
                "mode": "PINNED_SNAPSHOT",
                "note": "Seed run loaded the pinned World Bank snapshot. No live search was performed.",
                "started_at": WDI["retrieved_at"],
                "finished_at": WDI["retrieved_at"],
                "steps": [
                    "plan",
                    "ingest pinned snapshot",
                    "extract official observations",
                    "verify claims",
                    "compare comparable claims",
                    "draft SWOT with claim links",
                ],
            }
        ],
        "audit": [
            {"at": SEED_TIME, "actor": "seed", "action": "venture.created", "ref": vid},
            {"at": WDI["retrieved_at"], "actor": "worldbank-adapter", "action": "snapshot.pinned", "ref": SNAP_ID},
            {
                "at": SEED_TIME,
                "actor": "evidence-verifier",
                "action": "claims.verified",
                "ref": f"{len(claims)} claims",
            },
            {
                "at": SEED_TIME,
                "actor": "seed",
                "action": "forecast.locked",
                "ref": fc["versions"][0]["version_hash"][:16],
            },
        ],
    }


def s(text, ids, label=None):
    return {"text": text, "claim_ids": ids, "label": label or ("HYPOTHESIS" if not ids else "LINKED")}


clinicflow = venture(
    V1,
    "ClinicFlow",
    "Focused appointment scheduling and no-show reduction for independent US dental clinics.",
    "Healthcare software (dental operations)",
    "Front desks juggle phone scheduling, reminders and reschedules alongside a practice-management suite.",
    "Independent dental clinic owner or office manager",
    ["US"],
    "US",
    "Idea",
    {"amount": "60000", "currency": "USD"},
    ["No patient data in the MVP", "No PHI handling until a compliance review", "Single founder, part-time"],
    c1,
    SRC1,
    [
        {
            "id": f"cf-comp-{vendor['id']}",
            "name": vendor["name"],
            "label": "VENDOR_DOCUMENTED",
            "positioning": "Patient online booking",
            "strengths": "",
            "weaknesses": "",
            "pricing": vendor["pricing"]["price"],
            "claim_ids": [f"cf-{vendor['id']}-online-booking"],
        }
        for vendor in VENDORS
    ],
    [
        {
            "id": "cf-seg-1",
            "name": "Single-location independent clinics",
            "label": "HYPOTHESIS",
            "claim_ids": ["cf-c04"],
        },
        {"id": "cf-seg-2", "name": "Small groups (2 to 5 locations)", "label": "HYPOTHESIS", "claim_ids": ["cf-c05"]},
    ],
    {
        "strengths": [s("Narrow workflow scope keeps the build small", [], "HYPOTHESIS")],
        "weaknesses": [s("Clinic count and willingness to pay are unverified", ["cf-c08", "cf-c06"])],
        "opportunities": [s("Very high Internet use supports online reminders and booking", ["cf-c02"])],
        "threats": [s("Incumbent suites may bundle comparable scheduling features", [], "HYPOTHESIS")],
    },
    {
        "method": "bottom-up",
        "formula": "eligible clinics x monthly price x 12 x adoption",
        "inputs": [
            {"label": "Eligible clinics", "value": "200000", "claim_id": "cf-c08", "state": "UNVERIFIED"},
            {"label": "Monthly price (USD)", "value": "149", "claim_id": "cf-c06", "state": "HYPOTHESIS"},
            {
                "label": "Exclusions",
                "value": "Clinics owned by large groups using enterprise suites (not quantified)",
                "state": "HYPOTHESIS",
            },
        ],
        "adoption_scenarios": ["0.01", "0.05", "0.10"],
        "status": "NOT_ESTABLISHED",
        "note": "No TAM is asserted. The pool is illustrative until clinic counts are sourced from Census CBP.",
    },
    [
        scenario(
            "cf-s-con",
            "Conservative",
            {
                "currency": "USD",
                "months": 24,
                "starting_customers": "0",
                "new_customers_per_month": "3",
                "new_customer_growth_rate_monthly": "0.02",
                "monthly_churn_rate": "0.04",
                "price_per_customer_monthly": "119",
                "variable_cost_per_customer_monthly": "18",
                "fixed_costs_monthly": "6500",
                "cac_per_new_customer": "1400",
                "starting_cash": "60000",
                "step_costs": [{"label": "Support hire", "every_customers": "80", "monthly_cost": "4200"}],
                "fx": None,
            },
            "Simulated: lower price, higher churn and CAC",
        ),
        scenario(
            "cf-s-base",
            "Base",
            {
                "currency": "USD",
                "months": 24,
                "starting_customers": "0",
                "new_customers_per_month": "5",
                "new_customer_growth_rate_monthly": "0.04",
                "monthly_churn_rate": "0.025",
                "price_per_customer_monthly": "149",
                "variable_cost_per_customer_monthly": "16",
                "fixed_costs_monthly": "6500",
                "cac_per_new_customer": "900",
                "starting_cash": "60000",
                "step_costs": [{"label": "Support hire", "every_customers": "80", "monthly_cost": "4200"}],
                "fx": None,
            },
            "Simulated founder assumptions",
        ),
        scenario(
            "cf-s-amb",
            "Ambitious",
            {
                "currency": "USD",
                "months": 24,
                "starting_customers": "5",
                "new_customers_per_month": "8",
                "new_customer_growth_rate_monthly": "0.06",
                "monthly_churn_rate": "0.015",
                "price_per_customer_monthly": "179",
                "variable_cost_per_customer_monthly": "15",
                "fixed_costs_monthly": "7500",
                "cac_per_new_customer": "700",
                "starting_cash": "60000",
                "step_costs": [{"label": "Support hire", "every_customers": "80", "monthly_cost": "4200"}],
                "fx": None,
            },
            "Simulated optimistic case",
        ),
    ],
    [
        {
            "id": "cf-exp-1",
            "title": "Concierge pilot offer test",
            "hypothesis": "cf-c06",
            "method": "Manually record whether clinics accept a written paid-pilot offer. No outreach automation; recording only.",
            "metric": "accepted paid pilot offers",
            "denominator": "clinics that received a written offer",
            "success_gate": ">= 10 accepted offers within 90 days",
            "failure_gate": "< 3 accepted offers within 90 days",
            "status": "PLANNED",
            "outcome_status": None,
            "created_at": SEED_TIME,
            "label": "PROPOSED",
            # The paid pilot only makes sense once the problem and the integration path have evidence.
            "prerequisite_ids": ["cf-exp-0", "cf-exp-2"],
        },
        {
            "id": "cf-exp-0",
            "title": "Front-desk time study",
            "hypothesis": "cf-c04",
            "method": "Founder records how long scheduling and rescheduling calls take in a clinic they already work with. Recording only; no recruitment.",
            "metric": "median front-desk minutes per day on scheduling",
            "denominator": "observed clinic days",
            "success_gate": ">= 60 minutes median across >= 10 observed days",
            "failure_gate": "< 20 minutes median",
            "status": "PLANNED",
            "outcome_status": None,
            "created_at": SEED_TIME,
            "label": "PROPOSED",
            "prerequisite_ids": [],
        },
        {
            "id": "cf-exp-2",
            "title": "Practice-suite integration check",
            "hypothesis": "cf-c05",
            "method": "Review the published integration documentation of the practice-management suites the clinic uses and record whether appointment sync is supported.",
            "metric": "suites with a documented appointment-sync path",
            "denominator": "suites in use at observed clinics",
            "success_gate": ">= 1 documented sync path for the suite in use",
            "failure_gate": "no documented sync path",
            "status": "PLANNED",
            "outcome_status": None,
            "created_at": SEED_TIME,
            "label": "PROPOSED",
            "prerequisite_ids": [],
        },
    ],
    forecast(
        V1,
        {
            "id": "cf-ev-1",
            "title": "Paid pilot acceptance",
            "outcome_definition": ">= 10 accepted paid pilot offers",
            "denominator": "clinics that received a written offer",
            "geography": "US",
            "start_date": "2027-01-04",
            "deadline": "2027-04-04",
            "evaluator": "founder (manual record)",
            "evidence_standard": "signed offer acceptance or payment receipt stored locally",
        },
        "Illustrative forecast on fictional data. No pilot has been run.",
        "0.25",
        ["cf-c06 price is acceptable", "cf-c04 problem is felt by owners"],
    ),
    {
        "problem_evidence": {"level": 1, "evidence_ids": ["cf-c04"], "limitations": "Only a hypothesis"},
        "demand_affordability": {"level": 1, "evidence_ids": ["cf-c06"], "limitations": "Simulated price"},
        "market_quality": {"level": 2, "evidence_ids": ["cf-c02", "cf-c08"], "limitations": "Clinic count unverified"},
        "differentiation": {"level": 1, "evidence_ids": [], "limitations": "Mock archetypes only"},
        "unit_economics": {"level": 2, "evidence_ids": ["cf-c06", "cf-c07"], "limitations": "Simulated inputs"},
        "execution": {"level": 2, "evidence_ids": [], "limitations": "Self-assessed"},
        "regulatory": {"level": 2, "evidence_ids": [], "limitations": "PHI scope not reviewed"},
    },
    [
        {
            "id": "cf-flag-1",
            "category": "regulatory",
            "text": "Any patient data handling needs a HIPAA scope review before build.",
            "critical": False,
            "resolved": False,
            "refs": [],
        }
    ],
    [
        review_round(
            V1,
            c1,
            1,
            [
                rv(
                    "market",
                    "synthetic-family-a",
                    [
                        ("cf-c02", "SUPPORTED", ["ev-wdi-IT.NET.USER.ZS-US"], "Official statistic, recent"),
                        ("cf-c04", "UNCLEAR", [], "No evidence yet"),
                        ("cf-c05", "SUPPORTED", [], "Plausible coexistence"),
                        ("cf-c06", "UNCLEAR", [], "Simulated price"),
                        ("cf-c11", "UNCLEAR", [], "Depends on unverified count"),
                    ],
                ),
                rv(
                    "finance",
                    "synthetic-family-b",
                    [
                        ("cf-c02", "SUPPORTED", ["ev-wdi-IT.NET.USER.ZS-US"], "Agrees"),
                        ("cf-c04", "UNCLEAR", [], "Untested"),
                        ("cf-c05", "NOT_SUPPORTED", [], "Integration cost unknown"),
                        (
                            "cf-c06",
                            "NOT_SUPPORTED",
                            ["ev-invented-pricing-survey"],
                            "Cites a survey that is not in the bundle",
                        ),
                        ("cf-c11", "NOT_SUPPORTED", [], "Inputs unverified"),
                    ],
                ),
                rv(
                    "skeptic",
                    "synthetic-family-a",
                    [
                        ("cf-c10", "CONTESTED", ["ev-wdi-SP.POP.TOTL-US"], "Memo contradicts official population"),
                        ("cf-c02", "SUPPORTED", ["ev-wdi-IT.NET.USER.ZS-US"], "Internet use is not demand"),
                    ],
                ),
            ],
        )
    ],
)

shonar = venture(
    V2,
    "Shonar Budget",
    "A Bangla-first budgeting assistant for mobile-money users, using manually entered transactions only.",
    "Consumer fintech (personal budgeting)",
    "Households using mobile money lack a simple way to plan monthly spending in Bangla.",
    "Individual mobile-money user (consumer)",
    ["BD"],
    "BD",
    "Idea",
    {"amount": "3000000", "currency": "BDT"},
    ["No bank or mobile-money account integration", "No implied regulatory approval", "Offline-friendly Android first"],
    c2,
    SRC2,
    archetypes(
        V2,
        [
            (
                "Wallet app built-in insights",
                "Spending summaries inside a mobile-money wallet",
                "Already installed",
                "Limited planning features",
            ),
            (
                "Global budgeting app",
                "International budgeting app localized partially",
                "Mature features",
                "Weak Bangla and local context",
            ),
            ("Spreadsheet or notebook", "Manual tracking", "Free and familiar", "Effortful"),
            ("Bank-provided PFM", "Personal finance tools inside bank apps", "Trusted brand", "Only for banked users"),
            ("Savings group (informal)", "Community savings practices", "Social accountability", "No digital planning"),
        ],
    ),
    [
        {
            "id": "sb-seg-1",
            "name": "Urban mobile-money users",
            "label": "HYPOTHESIS",
            "claim_ids": ["sb-c01", "sb-c06"],
        },
        {"id": "sb-seg-2", "name": "Remittance-receiving households", "label": "HYPOTHESIS", "claim_ids": []},
    ],
    {
        "strengths": [s("Bangla-first design for a large population", ["sb-c03"])],
        "weaknesses": [s("Willingness to pay is simulated", ["sb-c07"])],
        "opportunities": [s("Internet use reaches about half the population", ["sb-c02"])],
        "threats": [s("Account ownership is lower than the founder assumed", ["sb-c01", "sb-c09"])],
    },
    {
        "method": "bottom-up",
        "formula": "adults with accounts x smartphone share x paid conversion x price x 12",
        "inputs": [
            {
                "label": "Account ownership (% of 15+)",
                "value": obs("FX.OWN.TOTL.ZS", "BD")["value"],
                "claim_id": "sb-c01",
                "state": "VERIFIED",
            },
            {
                "label": "Adult population (15+)",
                "value": None,
                "state": "MISSING",
                "note": "Not in snapshot. Total population cannot substitute for ages 15+.",
            },
            {"label": "Paid conversion", "value": None, "state": "MISSING"},
        ],
        "adoption_scenarios": ["0.005", "0.01", "0.02"],
        "status": "NOT_ESTABLISHED",
        "note": "Missing inputs are shown as missing, not zero. No market size is computed.",
    },
    [
        scenario(
            "sb-s-con",
            "Conservative",
            {
                "currency": "BDT",
                "months": 24,
                "starting_customers": "0",
                "new_customers_per_month": "150",
                "new_customer_growth_rate_monthly": "0.03",
                "monthly_churn_rate": "0.12",
                "price_per_customer_monthly": "79",
                "variable_cost_per_customer_monthly": "22",
                "fixed_costs_monthly": "180000",
                "cac_per_new_customer": "250",
                "starting_cash": "3000000",
                "step_costs": [{"label": "Support agent", "every_customers": "1500", "monthly_cost": "30000"}],
                "fx": fx_input("BD"),
            },
            "Simulated",
        ),
        scenario(
            "sb-s-base",
            "Base",
            {
                "currency": "BDT",
                "months": 24,
                "starting_customers": "0",
                "new_customers_per_month": "300",
                "new_customer_growth_rate_monthly": "0.05",
                "monthly_churn_rate": "0.08",
                "price_per_customer_monthly": "99",
                "variable_cost_per_customer_monthly": "20",
                "fixed_costs_monthly": "180000",
                "cac_per_new_customer": "180",
                "starting_cash": "3000000",
                "step_costs": [{"label": "Support agent", "every_customers": "1500", "monthly_cost": "30000"}],
                "fx": fx_input("BD"),
            },
            "Simulated founder assumptions",
        ),
        scenario(
            "sb-s-amb",
            "Ambitious",
            {
                "currency": "BDT",
                "months": 24,
                "starting_customers": "100",
                "new_customers_per_month": "600",
                "new_customer_growth_rate_monthly": "0.06",
                "monthly_churn_rate": "0.06",
                "price_per_customer_monthly": "129",
                "variable_cost_per_customer_monthly": "20",
                "fixed_costs_monthly": "220000",
                "cac_per_new_customer": "150",
                "starting_cash": "3000000",
                "step_costs": [{"label": "Support agent", "every_customers": "1500", "monthly_cost": "30000"}],
                "fx": fx_input("BD"),
            },
            "Simulated optimistic case",
        ),
    ],
    [
        {
            "id": "sb-exp-1",
            "title": "Prototype comprehension check",
            "hypothesis": "sb-c06",
            "method": "Record whether invited testers complete a monthly plan in the prototype. Recruitment is out of scope in this phase.",
            "metric": "testers completing a plan",
            "denominator": "testers who opened the prototype",
            "success_gate": None,
            "failure_gate": None,
            "status": "PROPOSED",
            "outcome_status": None,
            "created_at": SEED_TIME,
            "label": "PROPOSED",
            "note": "Gates not yet defined, so this is not a viable test yet.",
        }
    ],
    forecast(
        V2,
        {
            "id": "sb-ev-1",
            "title": "Paid conversion",
            "outcome_definition": ">= 3% of 30-day active users start a paid plan",
            "denominator": "30-day active users",
            "geography": "BD",
            "start_date": "2027-02-01",
            "deadline": "2027-05-01",
            "evaluator": "founder (manual record)",
            "evidence_standard": "app-store payment export stored locally",
        },
        "Illustrative forecast on fictional data. No app exists yet.",
        None,
        ["sb-c07 price is acceptable"],
    ),
    {
        "problem_evidence": {"level": 1, "evidence_ids": ["sb-c06"], "limitations": "Hypothesis"},
        "demand_affordability": {
            "level": 1,
            "evidence_ids": ["sb-c07", "sb-c01"],
            "limitations": "Account ownership is context, not demand",
        },
        "market_quality": {"level": 2, "evidence_ids": ["sb-c01", "sb-c02"], "limitations": "Adult population missing"},
        "differentiation": {"level": 1, "evidence_ids": [], "limitations": "Mock archetypes only"},
        "unit_economics": {"level": 1, "evidence_ids": ["sb-c07", "sb-c08"], "limitations": "Simulated"},
        "execution": {"level": 2, "evidence_ids": [], "limitations": "Self-assessed"},
        "regulatory": {"level": 1, "evidence_ids": [], "limitations": "Regulatory source not collected"},
    },
    [
        {
            "id": "sb-flag-1",
            "category": "regulatory",
            "text": "Partnering with mobile-money agents may require regulatory review. Not legal advice.",
            "critical": True,
            "resolved": False,
            "refs": ["sb-c10"],
        }
    ],
    [
        review_round(
            V2,
            c2,
            1,
            [
                rv(
                    "market",
                    "synthetic-family-a",
                    [
                        ("sb-c01", "SUPPORTED", ["ev-wdi-FX.OWN.TOTL.ZS-BD"], "Official"),
                        ("sb-c02", "SUPPORTED", ["ev-wdi-IT.NET.USER.ZS-BD"], "Official"),
                        ("sb-c04", "SUPPORTED", ["ev-wdi-PA.NUS.FCRF-BD"], "Official"),
                    ],
                ),
                rv(
                    "finance",
                    "synthetic-family-a",
                    [
                        ("sb-c01", "SUPPORTED", ["ev-wdi-FX.OWN.TOTL.ZS-BD"], "Agrees"),
                        ("sb-c02", "SUPPORTED", ["ev-wdi-IT.NET.USER.ZS-BD"], "Agrees"),
                        ("sb-c04", "SUPPORTED", ["ev-wdi-PA.NUS.FCRF-BD"], "Agrees"),
                    ],
                ),
                rv(
                    "skeptic",
                    "synthetic-family-b",
                    [],
                    available=False,
                    reason="Hosted reviewer disabled (opt-in not given). Shown to demonstrate limited independence.",
                ),
            ],
        )
    ],
)

auditbridge = venture(
    V3,
    "AuditBridge",
    "A B2B workflow for collecting and tracking supplier compliance documents, compared for US buyers and Bangladesh suppliers.",
    "B2B compliance software",
    "Buyers chase suppliers for certificates by email and spreadsheets, with missed renewals.",
    "Compliance or sourcing manager at an importing company",
    ["US", "BD"],
    "US",
    "Problem exploration",
    {"amount": "80000", "currency": "USD"},
    [
        "No legal advice; documents are tracked, not certified",
        "No supplier outreach automation",
        "Two-country comparison only",
    ],
    c3,
    SRC3,
    archetypes(
        V3,
        [
            (
                "Enterprise supplier-risk platform",
                "Broad supplier risk and audit suite",
                "Enterprise depth",
                "Heavy implementation",
            ),
            (
                "Procurement suite module",
                "Compliance module inside procurement software",
                "Bundled",
                "Generic document handling",
            ),
            ("Shared drive and spreadsheet", "Manual tracking", "Free", "No reminders or audit trail"),
            ("Third-party audit firm portal", "Audit firms collecting certificates", "Expert review", "Per-audit cost"),
            (
                "Local consultants (BD)",
                "Consultants assembling documents for suppliers",
                "Local knowledge",
                "Not software",
            ),
        ],
    ),
    [
        {"id": "ab-seg-1", "name": "US mid-size apparel importers", "label": "HYPOTHESIS", "claim_ids": ["ab-c07"]},
        {
            "id": "ab-seg-2",
            "name": "Bangladesh export suppliers (users, not payers)",
            "label": "HYPOTHESIS",
            "claim_ids": ["ab-c08"],
        },
    ],
    {
        "strengths": [s("Pricing converts transparently between USD and BDT with dated FX", ["ab-c12", "ab-c01"])],
        "weaknesses": [s("Regulatory driver is unsourced", ["ab-c09"])],
        "opportunities": [s("Buyer-funded seats avoid supplier affordability limits", ["ab-c08"])],
        "threats": [s("PPP-based pricing would be a methodology error", ["ab-c11"])],
    },
    {
        "method": "bottom-up",
        "formula": "eligible buyers x suppliers per buyer x seat price x 12 x adoption",
        "inputs": [
            {"label": "Eligible US buyers", "value": None, "state": "MISSING"},
            {"label": "Suppliers per buyer", "value": None, "state": "MISSING"},
            {"label": "Seat price (USD)", "value": "49", "claim_id": "ab-c07", "state": "HYPOTHESIS"},
        ],
        "adoption_scenarios": ["0.01", "0.03", "0.05"],
        "status": "NOT_ESTABLISHED",
        "note": "Missing inputs block any market size. No TAM is asserted.",
    },
    [
        scenario(
            "ab-s-con",
            "Conservative",
            {
                "currency": "USD",
                "months": 24,
                "starting_customers": "0",
                "new_customers_per_month": "4",
                "new_customer_growth_rate_monthly": "0.02",
                "monthly_churn_rate": "0.03",
                "price_per_customer_monthly": "390",
                "variable_cost_per_customer_monthly": "60",
                "fixed_costs_monthly": "9000",
                "cac_per_new_customer": "2500",
                "starting_cash": "80000",
                "step_costs": [{"label": "Support hire", "every_customers": "40", "monthly_cost": "5000"}],
                "fx": None,
            },
            "Simulated: buyer account = 8 supplier seats x USD 49 less discount",
        ),
        scenario(
            "ab-s-base",
            "Base",
            {
                "currency": "USD",
                "months": 24,
                "starting_customers": "0",
                "new_customers_per_month": "6",
                "new_customer_growth_rate_monthly": "0.04",
                "monthly_churn_rate": "0.02",
                "price_per_customer_monthly": "490",
                "variable_cost_per_customer_monthly": "55",
                "fixed_costs_monthly": "9000",
                "cac_per_new_customer": "1800",
                "starting_cash": "80000",
                "step_costs": [{"label": "Support hire", "every_customers": "40", "monthly_cost": "5000"}],
                "fx": None,
            },
            "Simulated: buyer account = 10 supplier seats x USD 49",
        ),
        scenario(
            "ab-s-amb",
            "Ambitious",
            {
                "currency": "USD",
                "months": 24,
                "starting_customers": "3",
                "new_customers_per_month": "9",
                "new_customer_growth_rate_monthly": "0.05",
                "monthly_churn_rate": "0.015",
                "price_per_customer_monthly": "590",
                "variable_cost_per_customer_monthly": "55",
                "fixed_costs_monthly": "10000",
                "cac_per_new_customer": "1500",
                "starting_cash": "80000",
                "step_costs": [{"label": "Support hire", "every_customers": "40", "monthly_cost": "5000"}],
                "fx": None,
            },
            "Simulated optimistic case",
        ),
        scenario(
            "ab-s-bd",
            "Base (Bangladesh ops, BDT)",
            {
                "currency": "BDT",
                "months": 24,
                "starting_customers": "0",
                "new_customers_per_month": "6",
                "new_customer_growth_rate_monthly": "0.04",
                "monthly_churn_rate": "0.02",
                "price_per_customer_monthly": str((Decimal(490) * Decimal(fx_bd["value"])).quantize(Decimal("0.01"))),
                "variable_cost_per_customer_monthly": str(
                    (Decimal(55) * Decimal(fx_bd["value"])).quantize(Decimal("0.01"))
                ),
                "fixed_costs_monthly": "450000",
                "cac_per_new_customer": str((Decimal(1800) * Decimal(fx_bd["value"])).quantize(Decimal("0.01"))),
                "starting_cash": str((Decimal(80000) * Decimal(fx_bd["value"])).quantize(Decimal("0.01"))),
                "step_costs": [{"label": "Dhaka support hire", "every_customers": "40", "monthly_cost": "90000"}],
                "fx": fx_input("BD"),
            },
            "Simulated: USD-billed revenue converted at nominal 2025 average FX; Dhaka team costs in BDT",
        ),
    ],
    [
        {
            "id": "ab-exp-1",
            "title": "Document-chase time log",
            "hypothesis": "ab-c06",
            "method": "Founder records time spent chasing documents in a design-partner workflow they already have access to. No new outreach.",
            "metric": "median minutes per document request",
            "denominator": "document requests logged",
            "success_gate": ">= 30 minutes median across >= 40 requests",
            "failure_gate": "< 10 minutes median",
            "status": "PLANNED",
            "outcome_status": None,
            "created_at": SEED_TIME,
            "label": "PROPOSED",
        }
    ],
    forecast(
        V3,
        {
            "id": "ab-ev-1",
            "title": "Design partner commitment",
            "outcome_definition": ">= 2 buyers sign a paid design-partner letter",
            "denominator": "buyers shown the prototype",
            "geography": "US",
            "start_date": "2027-01-11",
            "deadline": "2027-06-30",
            "evaluator": "founder (manual record)",
            "evidence_standard": "signed letter stored locally",
        },
        "Illustrative forecast on fictional data.",
        "0.30",
        ["ab-c07 buyers fund seats"],
    ),
    {
        "problem_evidence": {"level": 1, "evidence_ids": ["ab-c06"], "limitations": "Hypothesis"},
        "demand_affordability": {"level": 1, "evidence_ids": ["ab-c07", "ab-c08"], "limitations": "Simulated"},
        "market_quality": {"level": 1, "evidence_ids": ["ab-c05"], "limitations": "Buyer counts missing"},
        "differentiation": {"level": 1, "evidence_ids": [], "limitations": "Mock archetypes"},
        "unit_economics": {
            "level": 3,
            "evidence_ids": ["ab-c12", "ab-c01"],
            "limitations": "FX verified; price simulated",
        },
        "execution": {"level": 2, "evidence_ids": [], "limitations": "Self-assessed"},
        "regulatory": {"level": 1, "evidence_ids": ["ab-c09"], "limitations": "Unsourced"},
    },
    [
        {
            "id": "ab-flag-1",
            "category": "methodology",
            "text": "Do not set Bangladesh prices from PPP alone (claim ab-c11).",
            "critical": False,
            "resolved": False,
            "refs": ["ab-c11"],
        }
    ],
    [
        review_round(
            V3,
            c3,
            1,
            [
                rv(
                    "market",
                    "synthetic-family-a",
                    [
                        ("ab-c01", "SUPPORTED", ["ev-wdi-PA.NUS.FCRF-BD"], "Official"),
                        ("ab-c05", "SUPPORTED", ["ev-wdi-IT.NET.USER.ZS-BD"], "Official"),
                        ("ab-c12", "SUPPORTED", ["ev-wdi-PA.NUS.FCRF-BD"], "Arithmetic checks"),
                        ("ab-c06", "UNCLEAR", [], "No evidence"),
                    ],
                ),
                rv(
                    "finance",
                    "synthetic-family-b",
                    [
                        ("ab-c01", "SUPPORTED", ["ev-wdi-PA.NUS.FCRF-BD"], "Official"),
                        ("ab-c05", "SUPPORTED", ["ev-wdi-IT.NET.USER.ZS-BD"], "Official"),
                        ("ab-c12", "SUPPORTED", ["ev-wdi-PA.NUS.FCRF-BD"], "Arithmetic checks"),
                        ("ab-c11", "NOT_SUPPORTED", [], "PPP cannot set B2B prices"),
                    ],
                ),
                rv(
                    "skeptic",
                    "synthetic-family-c",
                    [
                        ("ab-c11", "CONTESTED", ["ev-wdi-PA.NUS.PPP-BD"], "PPP is a price-level comparison"),
                        ("ab-c12", "SUPPORTED", ["ev-wdi-PA.NUS.FCRF-BD"], "Uses nominal FX correctly"),
                    ],
                ),
            ],
        )
    ],
)

# Add the current comparison after the historical synthetic review has been frozen.
for vendor in VENDORS:
    source = {
        k: vendor[k]
        for k in (
            "source_id",
            "publisher",
            "title",
            "url",
            "kind",
            "license",
            "status",
            "status_reason",
            "snapshot_id",
            "retrieved_at",
            "locator",
        )
    }
    source["id"] = source.pop("source_id")
    source["label"] = "VENDOR_DOCUMENTED"
    clinicflow["sources"].append(source)
    claim = {
        "id": f"cf-{vendor['id']}-online-booking",
        "venture_id": V1,
        "text": vendor["claim_text"],
        "kind": "DOCUMENTED_FACT",
        "quote": vendor["excerpt"],
        "geography": vendor["geography"],
        "source_ids": [source["id"]],
        "snapshot_id": source["snapshot_id"],
        "evidence_ids": [],
        "label": "VENDOR_DOCUMENTED",
        "author": "seed:vendor-page-review",
        "research_run": None,
        "material": False,
        "critical": False,
        "weight": 0,
    }
    finalize_claims([claim])
    if claim["state"] == "VERIFIED":
        evidence_id = f"ev-{claim['id']}"
        claim["evidence_ids"] = [evidence_id]
        EVIDENCE.append(
            {
                "id": evidence_id,
                "source_id": source["id"],
                "snapshot_id": source["snapshot_id"],
                "locator": source["locator"],
                "excerpt": vendor["excerpt"],
                "human_url": source["url"],
                "geography": vendor["geography"],
            }
        )
    clinicflow["claims"].append(claim)

seed = {
    "schema_version": "seed-1.0.0",
    "generated_at": SEED_TIME,
    "label_legend": {
        "SEEDED_FICTIONAL": "Fictional venture created for the demo",
        "SOURCED": "Backed by a pinned real source snapshot",
        "SIMULATED": "Fictional internal assumption",
        "DERIVED": "Deterministic calculation from listed inputs",
        "MISSING": "Source not collected; nothing inferred",
        "MOCK_ARCHETYPE": "Unnamed illustrative competitor type, no real company data",
        "VENDOR_DOCUMENTED": "Attributed to an official vendor page, with verification state shown separately",
        "AUTHORED_SYNTHETIC": "Hand-authored reviewer trace; no model ran",
        "RECORDED": "Captured output of a real model run (none in the public seed)",
    },
    "snapshots": list(SNAPSHOTS.values()),
    "evidence": EVIDENCE,
    "contradictions_detected": CONTRADICTIONS,
    "ventures": [clinicflow, shonar, auditbridge],
}
out = ROOT / "packages/fixtures/seed/ventures.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(seed, indent=1, ensure_ascii=False) + "\n")
for v in seed["ventures"]:
    states: dict[str, int] = {}
    for c in v["claims"]:
        states[c["state"]] = states.get(c["state"], 0) + 1
    print(v["id"], len(v["claims"]), states)
