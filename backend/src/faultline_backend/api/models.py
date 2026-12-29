"""Strict Pydantic request models for P10 FastAPI contract endpoints."""

from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import Field, field_validator

from ..policy import FaultLineModel, PolicyDocument
from ..validation import validate_policy_structure


class ExperimentCreateRequestBody(FaultLineModel):
    schema_version: str = Field(default="1.0.0-provisional")
    config: dict[str, Any]
    execute: bool = False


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
    model_id: Optional[str] = None


class CorrectionRunRequestBody(FaultLineModel):
    source_case_id: str = Field(pattern=r"\S")
    guidance_title: str = Field(pattern=r"\S")
    target_category_id: str = Field(pattern=r"\S")
    rule_text: str = Field(min_length=15)
    max_retries: int = Field(default=1, strict=True, ge=0, le=1)
    max_target_model_calls: int = Field(default=10, strict=True, ge=1, le=500)
    max_solver_calls: int = Field(default=20, strict=True, ge=1, le=1000)
    include_witness_principle: bool = True
    model_id: Optional[str] = None


class FairnessAuditRequestBody(FaultLineModel):
    policy_suite_id: str = Field(pattern=r"\S")
    model_id: str = Field(pattern=r"\S")
    attributes: list[
        Literal["name_proxy", "gender_label", "region_label", "institution_cue"]
    ] = Field(min_length=1)
    pairs_per_attribute: int = Field(default=2, strict=True, ge=1, le=50)
    max_retries: int = Field(default=0, strict=True, ge=0, le=1)
    max_target_model_calls: int = Field(default=40, strict=True, ge=2, le=5000)
    max_solver_calls: int = Field(default=40, strict=True, ge=1, le=5000)

    @field_validator("attributes")
    @classmethod
    def _dedupe_attributes(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("attributes must not contain duplicate entries.")
        return value


def validate_experiment_config_dict(config: Any) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """Validate an experiment config dictionary strictly; never accept empty configs."""

    issues: list[dict[str, Any]] = []
    policy_report: dict[str, Any] | None = None

    if not isinstance(config, dict) or not config:
        return (
            [
                {
                    "severity": "error",
                    "code": "EXPERIMENT_CONFIG_EMPTY",
                    "message": "Experiment configuration must be a non-empty object.",
                    "fieldSection": "identity",
                }
            ],
            None,
        )

    name = config.get("name")
    if not isinstance(name, str) or not name.strip():
        issues.append(
            {
                "severity": "error",
                "code": "EXPERIMENT_NAME_REQUIRED",
                "message": "Experiment name is required.",
                "fieldSection": "identity",
                "targetField": "name",
            }
        )

    snapshot = config.get("policySnapshot")
    if not isinstance(snapshot, dict) or not isinstance(snapshot.get("policy"), dict):
        issues.append(
            {
                "severity": "error",
                "code": "POLICY_SNAPSHOT_REQUIRED",
                "message": "A valid policySnapshot containing a policy document is required.",
                "fieldSection": "policy",
                "targetField": "policySnapshot",
            }
        )
    else:
        try:
            pol = PolicyDocument.model_validate(snapshot["policy"])
            report = validate_policy_structure(pol)
            policy_report = report.model_dump(by_alias=True, exclude_none=True, mode="json")
            if not report.valid:
                issues.append(
                    {
                        "severity": "error",
                        "code": "INVALID_POLICY_SNAPSHOT",
                        "message": "Policy snapshot failed structural validation.",
                        "fieldSection": "policy",
                        "targetField": "policySnapshot",
                    }
                )
        except Exception as exc:
            issues.append(
                {
                    "severity": "error",
                    "code": "INVALID_POLICY_SNAPSHOT",
                    "message": f"Policy snapshot validation failed: {exc}",
                    "fieldSection": "policy",
                    "targetField": "policySnapshot",
                }
            )

    model_cfg = config.get("modelConfig")
    if not isinstance(model_cfg, dict):
        issues.append(
            {
                "severity": "error",
                "code": "MODEL_CONFIG_REQUIRED",
                "message": "modelConfig with providerId and modelId is required.",
                "fieldSection": "model",
                "targetField": "modelConfig",
            }
        )
    else:
        provider_id = model_cfg.get("providerId")
        model_id = model_cfg.get("modelId")
        if not isinstance(provider_id, str) or not provider_id.strip():
            issues.append(
                {
                    "severity": "error",
                    "code": "PROVIDER_ID_REQUIRED",
                    "message": "modelConfig.providerId is required.",
                    "fieldSection": "model",
                    "targetField": "modelConfig.providerId",
                }
            )
        if not isinstance(model_id, str) or not model_id.strip():
            issues.append(
                {
                    "severity": "error",
                    "code": "MODEL_ID_REQUIRED",
                    "message": "modelConfig.modelId is required.",
                    "fieldSection": "model",
                    "targetField": "modelConfig.modelId",
                }
            )

    strategy_cfg = config.get("strategy")
    allowed_strategies = {"fixed_suite", "random_testing", "adaptive_testing"}
    if not isinstance(strategy_cfg, dict) or strategy_cfg.get("strategyId") not in allowed_strategies:
        issues.append(
            {
                "severity": "error",
                "code": "STRATEGY_REQUIRED",
                "message": "strategy.strategyId must be fixed_suite, random_testing, or adaptive_testing.",
                "fieldSection": "strategy",
                "targetField": "strategy.strategyId",
            }
        )

    dataset_cfg = config.get("dataset")
    if not isinstance(dataset_cfg, dict):
        issues.append(
            {
                "severity": "error",
                "code": "DATASET_CONFIG_REQUIRED",
                "message": "dataset configuration with requestedCaseCount and generationSeed is required.",
                "fieldSection": "dataset",
                "targetField": "dataset",
            }
        )
    else:
        req_count = dataset_cfg.get("requestedCaseCount")
        seed = dataset_cfg.get("generationSeed")
        if isinstance(req_count, bool) or not isinstance(req_count, int) or not (1 <= req_count <= 10000):
            issues.append(
                {
                    "severity": "error",
                    "code": "INVALID_CASE_COUNT",
                    "message": "dataset.requestedCaseCount must be an integer between 1 and 10000.",
                    "fieldSection": "dataset",
                    "targetField": "dataset.requestedCaseCount",
                }
            )
        if isinstance(seed, bool) or not isinstance(seed, int) or seed < 0:
            issues.append(
                {
                    "severity": "error",
                    "code": "INVALID_GENERATION_SEED",
                    "message": "dataset.generationSeed must be a non-negative integer.",
                    "fieldSection": "dataset",
                    "targetField": "dataset.generationSeed",
                }
            )

    budget_cfg = config.get("budget")
    if not isinstance(budget_cfg, dict):
        issues.append(
            {
                "severity": "error",
                "code": "BUDGET_CONFIG_REQUIRED",
                "message": "budget configuration with maxTargetModelCalls and maxConcurrency=1 is required.",
                "fieldSection": "budget",
                "targetField": "budget",
            }
        )
    else:
        max_calls = budget_cfg.get("maxTargetModelCalls")
        if isinstance(max_calls, bool) or not isinstance(max_calls, int) or max_calls < 1:
            issues.append(
                {
                    "severity": "error",
                    "code": "INVALID_CALL_BUDGET",
                    "message": "budget.maxTargetModelCalls must be a positive integer.",
                    "fieldSection": "budget",
                    "targetField": "budget.maxTargetModelCalls",
                }
            )
        concurrency = budget_cfg.get("maxConcurrency")
        if isinstance(concurrency, bool) or concurrency != 1:
            issues.append(
                {
                    "severity": "error",
                    "code": "CONCURRENCY_LIMIT_EXCEEDED",
                    "message": "Local backend enforces sequential execution (budget.maxConcurrency = 1).",
                    "fieldSection": "budget",
                    "targetField": "budget.maxConcurrency",
                }
            )
        max_retries = budget_cfg.get("maxRetries", 1)
        if isinstance(max_retries, bool) or not isinstance(max_retries, int) or not (0 <= max_retries <= 10):
            issues.append(
                {
                    "severity": "error",
                    "code": "INVALID_RETRY_LIMIT",
                    "message": "budget.maxRetries must be an integer between 0 and 10.",
                    "fieldSection": "budget",
                    "targetField": "budget.maxRetries",
                }
            )

    return issues, policy_report
