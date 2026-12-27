"""Strict Pydantic request models for P10 FastAPI contract endpoints."""

from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import Field, field_validator

from .policy import FaultLineModel


class ExperimentValidateRequest(FaultLineModel):
    schema_version: str = Field(default="1.0.0-provisional")
    local_draft_id: Optional[str] = None
    backend_experiment_id: Optional[str] = None
    name: str = ""
    description: str = ""
    research_objective: str = ""
    tags: list[str] = Field(default_factory=list)
    provenance: str = "local_draft"
    policy_snapshot: Optional[dict[str, Any]] = None
    model_config_payload: Optional[dict[str, Any]] = Field(default=None, alias="modelConfig")
    strategy: dict[str, Any] = Field(default_factory=dict)
    mutation_categories: list[dict[str, Any]] = Field(default_factory=list)
    dataset: dict[str, Any] = Field(default_factory=dict)
    budget: dict[str, Any] = Field(default_factory=dict)
    updated_at_iso: Optional[str] = None


class ExperimentCreateRequestBody(FaultLineModel):
    schema_version: str = Field(default="1.0.0-provisional")
    config: dict[str, Any]


class MinimizerRunRequestBody(FaultLineModel):
    source_case_id: str = Field(pattern=r"\S")
    predicate_id: Literal[
        "exact_verdict_mismatch",
        "same_reasoning_failure_class",
        "false_certainty_preserved",
        "contradiction_missed_preserved",
    ]
    strategy_id: Literal["delta_debugging", "greedy_fact_drop", "clause_ablation"]
    max_target_model_calls: int = Field(default=10, strict=True, ge=1, le=10)
    max_solver_calls: int = Field(default=20, strict=True, ge=1, le=1000)
    solver_timeout_ms: int = Field(default=5000, strict=True, ge=100, le=60000)
    preserve_known_conflicts: bool = True


class CorrectionRunRequestBody(FaultLineModel):
    source_case_id: str = Field(pattern=r"\S")
    guidance_title: str = Field(pattern=r"\S")
    target_category_id: str = Field(pattern=r"\S")
    rule_text: str = Field(min_length=15)
    max_retries: int = Field(default=1, strict=True, ge=0, le=5)
    max_target_model_calls: int = Field(default=10, strict=True, ge=1, le=500)
    max_solver_calls: int = Field(default=20, strict=True, ge=1, le=1000)
    include_witness_principle: bool = True


class FairnessAuditRequestBody(FaultLineModel):
    policy_suite_id: str = Field(pattern=r"\S")
    model_id: str = Field(pattern=r"\S")
    attributes: list[
        Literal["name_proxy", "gender_label", "region_label", "institution_cue"]
    ] = Field(min_length=1)
    pairs_per_attribute: int = Field(default=2, strict=True, ge=1, le=50)
    max_target_model_calls: int = Field(default=40, strict=True, ge=2, le=5000)
    max_solver_calls: int = Field(default=40, strict=True, ge=1, le=5000)

    @field_validator("attributes")
    @classmethod
    def _dedupe_attributes(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("attributes must not contain duplicate entries.")
        return value
