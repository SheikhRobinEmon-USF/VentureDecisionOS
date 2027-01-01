from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

COUNTRIES = ("US", "BD")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class VentureCreate(Strict):
    name: str = Field(min_length=2, max_length=80)
    idea: str = Field(min_length=10, max_length=1000)
    industry: str = Field(default="", max_length=120)
    problem: str = Field(default="", max_length=1000)
    buyer: str = Field(default="", max_length=200)
    countries: list[Literal["US", "BD"]] = Field(min_length=1, max_length=2)
    primary_country: Literal["US", "BD"] | None = None
    stage: Literal["Idea", "Problem exploration", "Prototype", "Pilot", "Revenue"] = "Idea"
    budget: dict[str, str] | None = None
    constraints: list[str] = Field(default_factory=list, max_length=12)


class VenturePatch(Strict):
    expected_revision: int | None = None
    name: str | None = Field(default=None, min_length=2, max_length=80)
    idea: str | None = Field(default=None, max_length=1000)
    industry: str | None = None
    problem: str | None = None
    buyer: str | None = None
    countries: list[Literal["US", "BD"]] | None = None
    primary_country: Literal["US", "BD"] | None = None
    stage: str | None = None
    budget: dict[str, str] | None = None
    constraints: list[str] | None = None
    rubric_answers: dict[str, Any] | None = None
    flags: list[dict[str, Any]] | None = None
    swot: dict[str, Any] | None = None
    stage_threshold: str | None = None


class ClaimProposal(Strict):
    text: str = Field(min_length=5, max_length=600)
    kind: Literal["OBSERVED", "OFFICIAL_STATISTIC", "DOCUMENTED_FACT", "DERIVED_ESTIMATE", "HYPOTHESIS"] = (
        "DOCUMENTED_FACT"
    )
    quote: str | None = Field(default=None, max_length=1200)
    snapshot_id: str | None = None
    metric_key: str | None = None
    metric_value: str | None = Field(default=None, max_length=40)
    metric_unit: str | None = Field(default=None, max_length=80)
    period: str | None = Field(default=None, max_length=20)
    geography: Literal["US", "BD"] | None = None
    material: bool = True
    critical: bool = False
    weight: int = Field(default=1, ge=1, le=5)
    derivation: dict[str, Any] | None = None


class ResearchRunCreate(Strict):
    venture_id: str
    countries: list[Literal["US", "BD"]] = Field(default_factory=list, max_length=2)
    urls: list[str] = Field(default_factory=list, max_length=5)
    use_worldbank: bool = True
    extract_with_model: bool = False

    @field_validator("urls")
    @classmethod
    def _urls(cls, v: list[str]) -> list[str]:
        return [u.strip() for u in v if u.strip()]


class ScenarioCreate(Strict):
    name: str = Field(min_length=1, max_length=80)
    parent_id: str | None = None
    inputs: dict[str, Any]


class ExperimentCreate(Strict):
    title: str = Field(min_length=3, max_length=160)
    hypothesis: str = Field(default="", max_length=80)
    method: str = Field(min_length=3, max_length=1000)
    metric: str = Field(min_length=2, max_length=200)
    denominator: str = Field(min_length=2, max_length=200)
    success_gate: str | None = Field(default=None, max_length=200)
    failure_gate: str | None = Field(default=None, max_length=200)
    status: Literal["PROPOSED", "PLANNED"] = "PROPOSED"
    prerequisite_ids: list[str] = Field(default_factory=list, max_length=10)


class ExperimentPatch(Strict):
    status: Literal["PROPOSED", "PLANNED", "RUNNING", "SUCCEEDED", "FAILED", "INCONCLUSIVE", "ABANDONED"] | None = None
    outcome_status: Literal["CONFIRMED", "SELF_REPORTED", "DISPUTED", "PENDING", "EXPIRED", "MISSING"] | None = None
    success_gate: str | None = None
    failure_gate: str | None = None
    result_note: str | None = Field(default=None, max_length=1000)
    prerequisite_ids: list[str] | None = Field(default=None, max_length=10)


class ForecastEventCreate(Strict):
    title: str = Field(min_length=3, max_length=160)
    outcome_definition: str = Field(min_length=3, max_length=400)
    denominator: str = Field(min_length=2, max_length=200)
    geography: Literal["US", "BD"]
    start_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    deadline: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    evaluator: str = Field(min_length=2, max_length=200)
    evidence_standard: str = Field(min_length=3, max_length=400)


class ForecastLock(Strict):
    probability: str | None = Field(default=None, max_length=12)
    confidence_label: Literal["LOW", "MEDIUM", "HIGH"] | None = None
    rationale: str = Field(default="", max_length=2000)
    assumptions: list[str] = Field(default_factory=list, max_length=20)
    evidence_snapshot_id: str | None = None
    calibration: Literal["UNCALIBRATED"] = "UNCALIBRATED"


class OutcomeCreate(Strict):
    status: Literal["CONFIRMED", "SELF_REPORTED", "DISPUTED", "PENDING", "EXPIRED", "MISSING"]
    note: str = Field(default="", max_length=2000)
    evidence: str = Field(default="", max_length=1000)
    illustrative: bool = True


class ManualDecision(Strict):
    decision: Literal["BUILD", "EXPERIMENT", "PIVOT", "STOP", "INSUFFICIENT_EVIDENCE"]
    rationale: str = Field(min_length=5, max_length=2000)


class IdeaRequest(Strict):
    industry: str = Field(min_length=2, max_length=120)
    countries: list[Literal["US", "BD"]] = Field(min_length=1, max_length=2)
    budget: str = Field(default="", max_length=60)
    problem_space: str = Field(default="", max_length=500)
    consent_hosted: bool = False


class BudgetLimits(Strict):
    currency: Literal["USD", "BDT"]
    cost_limit: str = Field(max_length=20)
    effort_hours_limit: str = Field(max_length=20)


class BudgetCandidate(Strict):
    id: str = Field(min_length=1, max_length=60)
    venture_id: str = Field(min_length=1, max_length=80)
    claim_id: str = Field(min_length=1, max_length=80)
    title: str = Field(default="", max_length=200)
    cost: str = Field(max_length=20)
    effort_hours: str = Field(max_length=20)
    value_score: str = Field(max_length=10)
    experiment_id: str | None = Field(default=None, max_length=80)


class BudgetPlanRequest(Strict):
    budget: BudgetLimits
    venture_ids: list[str] = Field(min_length=1, max_length=5)
    candidates: list[BudgetCandidate] = Field(default_factory=list, max_length=40)


class BudgetPlanSave(BudgetPlanRequest):
    label: str = Field(default="", max_length=120)


class RevenueAccount(Strict):
    id: str = Field(min_length=1, max_length=60)
    name: str = Field(max_length=120)
    kind: Literal["CUSTOMER", "SEGMENT"] = "CUSTOMER"
    monthly_revenue: str = Field(max_length=20)


class CustomerLoss(Strict):
    account_ids: list[str] = Field(default_factory=list, max_length=25)
    month: int = Field(default=1, ge=1, le=24)


class ConcentrationRequest(Strict):
    scenario_id: str = Field(min_length=1, max_length=80)
    accounts: list[RevenueAccount] = Field(max_length=25)
    loss: CustomerLoss = Field(default_factory=CustomerLoss)


class ConcentrationSave(ConcentrationRequest):
    label: str = Field(default="", max_length=120)
