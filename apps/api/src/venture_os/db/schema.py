"""Relational schema. PostgreSQL is the source of truth; append-only tables are enforced by triggers."""

from __future__ import annotations

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    Numeric,
    Table,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB

metadata = MetaData()

ventures = Table(
    "ventures",
    metadata,
    Column("id", Text, primary_key=True),
    Column("name", Text, nullable=False),
    Column("label", Text, nullable=False, server_default="USER_ENTERED"),
    Column("data", JSONB, nullable=False),
    Column("revision", Integer, nullable=False, server_default="1"),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

sources = Table(
    "sources",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=True),
    Column("publisher", Text, nullable=False),
    Column("title", Text, nullable=False),
    Column("url", Text),
    Column("kind", Text, nullable=False),
    Column("license", Text),
    Column("status", Text, nullable=False),
    Column("status_reason", Text),
    Column("label", Text, nullable=False),
    Column("snapshot_id", Text),
    Column("locator", Text),
    Column("retrieved_at", DateTime(timezone=True)),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

source_snapshots = Table(
    "source_snapshots",
    metadata,
    Column("id", Text, primary_key=True),
    Column("source_id", Text, ForeignKey("sources.id", ondelete="CASCADE"), nullable=False),
    Column("url", Text),
    Column("final_url", Text),
    Column("status", Text, nullable=False),
    Column("error_code", Text),
    Column("content_type", Text),
    Column("retrieved_at", DateTime(timezone=True), nullable=False),
    Column("raw_sha256", Text),
    Column("text_sha256", Text),
    Column("text", Text, nullable=False, server_default=""),
    Column("geography", Text),
    Column("reporting_period", Text),
    Column("transformation", JSONB, nullable=False, server_default=text("'[]'::jsonb")),
    Column("meta", JSONB, nullable=False, server_default=text("'{}'::jsonb")),
)

evidence = Table(
    "evidence",
    metadata,
    Column("id", Text, primary_key=True),
    Column("snapshot_id", Text, ForeignKey("source_snapshots.id", ondelete="CASCADE"), nullable=False),
    Column("source_id", Text, nullable=False),
    Column("locator", Text, nullable=False),
    Column("excerpt", Text, nullable=False),
    Column("data", JSONB, nullable=False),
)

economic_observations = Table(
    "economic_observations",
    metadata,
    Column("id", BigInteger, primary_key=True, autoincrement=True),
    Column("snapshot_id", Text, ForeignKey("source_snapshots.id", ondelete="CASCADE"), nullable=False),
    Column("evidence_id", Text, nullable=False),
    Column("indicator", Text, nullable=False),
    Column("country", Text, nullable=False),
    Column("period", Text, nullable=False),
    Column("value", Numeric(38, 18)),
    Column("unit", Text, nullable=False),
    Column("source_last_updated", Text),
    UniqueConstraint("snapshot_id", "indicator", "country", "period"),
)

claims = Table(
    "claims",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    Column("version", Integer, nullable=False, server_default="1"),
    Column("state", Text, nullable=False),
    Column("kind", Text, nullable=False),
    Column("material", Boolean, nullable=False, server_default="false"),
    Column("critical", Boolean, nullable=False, server_default="false"),
    Column("data", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Index("ix_claims_venture", "venture_id"),
)

research_runs = Table(
    "research_runs",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    Column("status", Text, nullable=False),
    Column("fingerprint", Text, nullable=False),
    Column("input", JSONB, nullable=False),
    Column("attempts", Integer, nullable=False, server_default="0"),
    Column("max_attempts", Integer, nullable=False, server_default="3"),
    Column("lease_owner", Text),
    Column("lease_expires_at", DateTime(timezone=True)),
    Column("cancel_requested", Boolean, nullable=False, server_default="false"),
    Column("steps", JSONB, nullable=False, server_default=text("'[]'::jsonb")),
    Column("result", JSONB),
    Column("error", Text),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("started_at", DateTime(timezone=True)),
    Column("finished_at", DateTime(timezone=True)),
    Index(
        "ux_research_active_fingerprint",
        "fingerprint",
        unique=True,
        postgresql_where=text("status IN ('QUEUED','RUNNING')"),
    ),
)

review_rounds = Table(
    "review_rounds",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    Column("round", Integer, nullable=False),
    Column("fixture_kind", Text, nullable=False),
    Column("bundle_hash", Text, nullable=False),
    Column("data", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

scenarios = Table(
    "scenarios",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    Column("name", Text, nullable=False),
    Column("version", Integer, nullable=False),
    Column("parent_id", Text),
    Column("inputs", JSONB, nullable=False),
    Column("inputs_hash", Text, nullable=False),
    Column("engine_version", Text, nullable=False),
    Column("data", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

experiments = Table(
    "experiments",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    Column("status", Text, nullable=False),
    Column("data", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("updated_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

forecast_events = Table(
    "forecast_events",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    Column("definition", JSONB, nullable=False),
    Column("definition_hash", Text, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

forecast_versions = Table(
    "forecast_versions",
    metadata,
    Column("version_hash", Text, primary_key=True),
    Column("event_id", Text, ForeignKey("forecast_events.id", ondelete="CASCADE"), nullable=False),
    Column("version_number", Integer, nullable=False),
    Column("payload", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    UniqueConstraint("event_id", "version_number"),
)

forecast_outcomes = Table(
    "forecast_outcomes",
    metadata,
    Column("id", Text, primary_key=True),
    Column("event_id", Text, ForeignKey("forecast_events.id", ondelete="CASCADE"), nullable=False),
    Column("status", Text, nullable=False),
    Column("data", JSONB, nullable=False),
    Column("recorded_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

decisions = Table(
    "decisions",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    Column("inputs_hash", Text, nullable=False),
    Column("recommendation", Text, nullable=False),
    Column("manual", JSONB),
    Column("data", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

research_budget_plans = Table(
    "research_budget_plans",
    metadata,
    Column("id", Text, primary_key=True),
    Column("label", Text, nullable=False),
    Column("currency", Text, nullable=False),
    # Cross-venture: venture ids live in the JSON payload, so deleting a venture never rewrites a plan.
    Column("venture_ids", JSONB, nullable=False),
    Column("inputs_hash", Text, nullable=False),
    Column("planner_version", Text, nullable=False),
    Column("request", JSONB, nullable=False),
    Column("result", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

concentration_analyses = Table(
    "concentration_analyses",
    metadata,
    Column("id", Text, primary_key=True),
    Column("venture_id", Text, ForeignKey("ventures.id", ondelete="CASCADE"), nullable=False),
    # The scenario version is referenced, never copied back or changed.
    Column("scenario_id", Text, nullable=False),
    Column("label", Text, nullable=False),
    Column("inputs_hash", Text, nullable=False),
    Column("engine_version", Text, nullable=False),
    Column("request", JSONB, nullable=False),
    Column("result", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)

audit_log = Table(
    "audit_log",
    metadata,
    Column("id", BigInteger, primary_key=True, autoincrement=True),
    Column("venture_id", Text),
    Column("at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("actor", Text, nullable=False),
    Column("action", Text, nullable=False),
    Column("ref", Text),
    Column("detail", JSONB, nullable=False, server_default=text("'{}'::jsonb")),
)

APPEND_ONLY = (
    "source_snapshots",
    "evidence",
    "review_rounds",
    "scenarios",
    "forecast_events",
    "forecast_versions",
    "forecast_outcomes",
    "decisions",
    "research_budget_plans",
    "concentration_analyses",
    "audit_log",
)

TRIGGER_FUNCTION = """
CREATE OR REPLACE FUNCTION vdos_forbid_mutation() RETURNS trigger AS $$
BEGIN
  IF current_setting('vdos.allow_cascade', true) = 'on' AND TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'append-only table %: % is not permitted', TG_TABLE_NAME, TG_OP USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;
"""
