from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ReviewVerdict(BaseModel):
    claim_id: str = Field(max_length=80)
    verdict: Literal["SUPPORTED", "NOT_SUPPORTED", "CONTESTED", "UNCLEAR"]
    evidence_ids: list[str] = Field(default_factory=list, max_length=10)
    rationale: str = Field(default="", max_length=600)


class ReviewOutput(BaseModel):
    verdicts: list[ReviewVerdict] = Field(default_factory=list, max_length=40)
    limitations: str = Field(default="", max_length=800)


class IdeaSuggestion(BaseModel):
    name: str = Field(max_length=80)
    idea: str = Field(max_length=400)
    industry: str = Field(max_length=80)
    buyer: str = Field(max_length=120)
    key_assumption: str = Field(max_length=300)


class IdeaSuggestions(BaseModel):
    ideas: list[IdeaSuggestion] = Field(max_length=5)


class ExtractedClaim(BaseModel):
    text: str = Field(max_length=400)
    quote: str = Field(max_length=600)
    metric_value: str | None = Field(default=None, max_length=40)
    metric_unit: str | None = Field(default=None, max_length=80)
    period: str | None = Field(default=None, max_length=20)
    geography: str | None = Field(default=None, max_length=8)


class ExtractedClaims(BaseModel):
    claims: list[ExtractedClaim] = Field(default_factory=list, max_length=15)
