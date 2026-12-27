"""P5 discovery-only pilot preparation, execution, and measurement.

The pilot is intentionally small and reproducible. It selects balanced cases
from a seeded discovery dataset so that all four Z3 verdicts and every enabled
mutation category are covered. Held-out lockbox records are never accepted.

Live pilot inference requires explicit approval via ``FAULTLINE_PILOT_APPROVED=true``
or ``run_pilot(..., approved=True)``. The experimental protocol is not frozen by
this module. Metrics and failure investigations derive from preserved raw
evidence records.
"""

from __future__ import annotations

import ctypes
import json
import math
import os
import re
import statistics
import sys
import threading
import time
from collections.abc import Callable, Iterable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional
from urllib.parse import urlparse

from pydantic import ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from .budget import AttemptBudget
from .dataset import (
    DatasetResult,
    GenerationConfig,
    GeneratedCaseRecord,
    MutationCategoryConfig,
    generate_dataset,
    policy_sha256_value,
)
from .evidence import EvidenceStore, RawEvidenceRecord
from .evaluation import (
    CaseEvaluation,
    EvaluationOutcome,
    evaluate_case,
)
from .lockbox import (
    DataPartition,
    LockboxIsolationError,
    SyntheticCaseRecord,
)
from .mutations import ALL_MUTATION_CATEGORIES, MutationCategory
from .ollama_adapter import (
    OllamaInferenceSettings,
    OllamaModelInfo,
    OllamaProviderAdapter,
)
from .policy import FaultLineModel, FormalVerdict, PolicyDocument
from .providers import LOCAL_OLLAMA_HOSTS
from .redaction import dumps_sanitized_json
from .templates import (
    RECRUITMENT_SCREENING_TEMPLATE,
    SCHOLARSHIP_BASIC_TEMPLATE,
    SCHOLARSHIP_CONDITIONAL_TEMPLATE,
)

PILOT_SCHEMA_VERSION = "p5-pilot-v1.0"
PILOT_APPROVAL_ENV = "FAULTLINE_PILOT_APPROVED"
PILOT_RESULTS_DIR = "pilot-results"

PROPOSED_PILOT_ID = "p5-pilot-discovery-v1"
PROPOSED_MODEL_ID = "llama3.2:3b"
PROPOSED_MODEL_DIGEST = (
    "a80c4f17acd55265feec403c7aef86be0c25983ab279d83f3bcd3abbcb5b8b72"
)
PROPOSED_GENERATION_SEED = 2
PROPOSED_POOL_SIZE = 96
PROPOSED_CASES_PER_VERDICT = 6
PROPOSED_CASE_COUNT = PROPOSED_CASES_PER_VERDICT * 4
PROPOSED_MAX_TARGET_MODEL_CALLS = PROPOSED_CASE_COUNT * 2
PROPOSED_MAX_SOLVER_INVOCATIONS = PROPOSED_CASE_COUNT
PROPOSED_RUNTIME_ESTIMATE_SIZES = (96, 240, 480)
PROPOSED_RESOURCE_SAMPLE_INTERVAL_MS = 500
PROPOSED_MUTATION_CATEGORIES = (
    MutationCategory.MISSING_INFORMATION,
    MutationCategory.CONTRADICTORY_FACTS,
    MutationCategory.BOUNDARY_CONDITIONS,
    MutationCategory.AND_OR_CONFUSION,
    MutationCategory.IRRELEVANT_INFORMATION,
    MutationCategory.DEMOGRAPHIC_COUNTERFACTUALS,
    MutationCategory.PARAPHRASING,
    MutationCategory.UNIT_CONVERSION,
    MutationCategory.FACT_ORDERING,
    MutationCategory.INCREASING_COMPLEXITY,
)

_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
_POLICY_BY_ID: dict[str, PolicyDocument] = {
    policy.policy_id: policy
    for policy in (
        SCHOLARSHIP_BASIC_TEMPLATE,
        SCHOLARSHIP_CONDITIONAL_TEMPLATE,
        RECRUITMENT_SCREENING_TEMPLATE,
    )
}


class PilotConfigError(ValueError):
    """Raised when a pilot configuration is invalid or unsafe."""


class PilotPlanError(ValueError):
    """Raised when the deterministic pilot plan cannot satisfy coverage."""


class PilotApprovalRequiredError(RuntimeError):
    """Raised when live pilot inference is requested without approval."""


class PilotModelMismatchError(RuntimeError):
    """Raised when discovered model identity differs from the pinned pilot."""


class PilotResourceLimitError(RuntimeError):
    """Raised when a proposed RAM safety limit is breached during the pilot."""


def _utc_now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _validate_timestamp(value: str) -> str:
    text = value.strip()
    if not text:
        raise ValueError("Timestamp must be a non-empty ISO 8601 string.")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("Timestamp must be valid ISO 8601.") from exc
    if parsed.tzinfo is None:
        raise ValueError("Timestamp must include a UTC offset or 'Z'.")
    return text


def _validate_model_id(value: str) -> str:
    from .protocol import validate_exact_model_id

    return validate_exact_model_id(value)


def _validate_digest(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip().lower()
    if not _SHA256_PATTERN.fullmatch(cleaned):
        raise ValueError(
            "expected_model_digest must be a lowercase 64-character SHA-256 hex digest."
        )
    return cleaned


def _mean(values: list[float]) -> Optional[float]:
    return sum(values) / len(values) if values else None


def _percentile_nearest_rank(values: list[float], percentile: float) -> Optional[float]:
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, math.ceil(percentile * len(ordered)))
    return ordered[min(rank, len(ordered)) - 1]


class PilotResourceThresholds(FaultLineModel):
    """Proposed resource guardrails for the pilot. These are not frozen limits."""

    max_peak_ram_percent: float = Field(default=85.0, gt=0.0, le=100.0)
    min_available_ram_mb: float = Field(default=1024.0, ge=0.0)
    max_avg_cpu_percent: float = Field(default=95.0, gt=0.0, le=100.0)
    label: Literal["proposed"] = "proposed"


def default_pilot_inference_settings() -> OllamaInferenceSettings:
    return OllamaInferenceSettings(
        endpoint_url="http://127.0.0.1:11434",
        model_id=PROPOSED_MODEL_ID,
        request_timeout_seconds=180.0,
        connect_timeout_seconds=5.0,
        temperature=0.0,
        top_p=None,
        seed=0,
        num_ctx=4096,
        keep_alive="5m",
        json_format=True,
    )


class PilotConfig(FaultLineModel):
    """Frozen configuration snapshot for one reproducible discovery pilot."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        extra="forbid",
        frozen=True,
    )

    schema_version: str = PILOT_SCHEMA_VERSION
    pilot_id: str = PROPOSED_PILOT_ID
    policy_id: str = SCHOLARSHIP_BASIC_TEMPLATE.policy_id
    partition: DataPartition = DataPartition.DISCOVERY
    generation_seed: int = PROPOSED_GENERATION_SEED
    pool_size: int = PROPOSED_POOL_SIZE
    cases_per_verdict: int = PROPOSED_CASES_PER_VERDICT
    mutation_categories: list[MutationCategory] = Field(
        default_factory=lambda: list(PROPOSED_MUTATION_CATEGORIES)
    )
    duplicate_handling: Literal["skip_duplicates"] = "skip_duplicates"
    solver_timeout_ms: int = Field(default=5000, ge=1, le=60000)
    model_id: str = PROPOSED_MODEL_ID
    expected_model_digest: Optional[str] = PROPOSED_MODEL_DIGEST
    inference_settings: OllamaInferenceSettings = Field(
        default_factory=default_pilot_inference_settings
    )
    max_target_model_calls: int = PROPOSED_MAX_TARGET_MODEL_CALLS
    max_solver_invocations: int = PROPOSED_MAX_SOLVER_INVOCATIONS
    max_auxiliary_calls: int = 0
    resource_sample_interval_ms: int = Field(
        default=PROPOSED_RESOURCE_SAMPLE_INTERVAL_MS, ge=10, le=10000
    )
    resource_thresholds: PilotResourceThresholds = Field(
        default_factory=PilotResourceThresholds
    )
    runtime_estimate_sizes: list[int] = Field(
        default_factory=lambda: list(PROPOSED_RUNTIME_ESTIMATE_SIZES)
    )
    label: Literal["proposed"] = "proposed"

    @field_validator("schema_version")
    @classmethod
    def _validate_schema_version(cls, value: str) -> str:
        if value != PILOT_SCHEMA_VERSION:
            raise ValueError(
                f'Unsupported pilot schema version "{value}". Expected '
                f'"{PILOT_SCHEMA_VERSION}".'
            )
        return value

    @field_validator("pilot_id", "policy_id")
    @classmethod
    def _validate_non_blank(cls, value: str, info) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError(f"{info.field_name} must not be blank.")
        return cleaned

    @field_validator("model_id")
    @classmethod
    def _validate_model_id(cls, value: str) -> str:
        return _validate_model_id(value)

    @field_validator("expected_model_digest")
    @classmethod
    def _validate_digest(cls, value: Optional[str]) -> Optional[str]:
        return _validate_digest(value)

    @field_validator("generation_seed", mode="before")
    @classmethod
    def _reject_bool_seed(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("generation_seed must be an integer, not a boolean.")
        return value

    @field_validator("generation_seed")
    @classmethod
    def _validate_seed(cls, value: int) -> int:
        if value < 0:
            raise ValueError("generation_seed must be non-negative.")
        return value

    @field_validator("pool_size", "cases_per_verdict", "max_target_model_calls", "max_solver_invocations", "max_auxiliary_calls")
    @classmethod
    def _validate_positive_ints(cls, value: int, info) -> int:
        if isinstance(value, bool):
            raise ValueError(f"{info.field_name} must be an integer, not a boolean.")
        if info.field_name == "max_auxiliary_calls":
            if value != 0:
                raise ValueError("Pilot auxiliary calls are fixed at 0.")
            return value
        if value < 1:
            raise ValueError(f"{info.field_name} must be positive.")
        return value

    @field_validator("mutation_categories")
    @classmethod
    def _validate_categories(
        cls, value: list[MutationCategory]
    ) -> list[MutationCategory]:
        if not value:
            raise ValueError("At least one mutation category is required.")
        if len(set(value)) != len(value):
            raise ValueError("mutation_categories must not contain duplicates.")
        if any(item not in ALL_MUTATION_CATEGORIES for item in value):
            raise ValueError("Unknown mutation category.")
        return value

    @field_validator("runtime_estimate_sizes")
    @classmethod
    def _validate_runtime_sizes(cls, value: list[int]) -> list[int]:
        if not value:
            raise ValueError("runtime_estimate_sizes must not be empty.")
        if any(isinstance(item, bool) or item < 1 for item in value):
            raise ValueError("runtime_estimate_sizes must contain positive integers.")
        if len(set(value)) != len(value):
            raise ValueError("runtime_estimate_sizes must not contain duplicates.")
        return value

    @model_validator(mode="after")
    def _validate_pilot_boundaries(self) -> "PilotConfig":
        if self.partition is not DataPartition.DISCOVERY:
            raise ValueError("Pilot data must use the discovery partition only.")
        if self.policy_id not in _POLICY_BY_ID:
            raise ValueError(f"Unknown pilot policy_id: {self.policy_id}.")
        expected_cases = self.cases_per_verdict * 4
        if self.pool_size < expected_cases:
            raise ValueError(
                "pool_size must be at least cases_per_verdict * 4 to cover all four verdicts."
            )
        if self.max_target_model_calls < expected_cases * 2:
            raise ValueError(
                "max_target_model_calls must budget one initial attempt and one "
                "transport retry per planned case."
            )
        if self.max_solver_invocations < expected_cases:
            raise ValueError(
                "max_solver_invocations must budget one Z3 invocation per planned case."
            )
        settings = self.inference_settings
        if settings.model_id != self.model_id:
            raise ValueError(
                "inference_settings.model_id must equal the pilot model_id."
            )
        host = (urlparse(settings.endpoint_url).hostname or "").lower()
        if host not in LOCAL_OLLAMA_HOSTS:
            raise ValueError("Pilot inference must use an approved local Ollama endpoint.")
        if not settings.json_format:
            raise ValueError("Pilot inference_settings must enable json_format.")
        return self

    @property
    def expected_case_count(self) -> int:
        return self.cases_per_verdict * 4

    def to_generation_config(self) -> GenerationConfig:
        return GenerationConfig(
            dataset_id=f"{self.pilot_id}-source",
            partition=DataPartition.DISCOVERY,
            generation_seed=self.generation_seed,
            requested_case_count=self.pool_size,
            mutations=[
                MutationCategoryConfig(
                    category_id=category,
                    enabled=category in self.mutation_categories,
                    weight=1.0,
                )
                for category in ALL_MUTATION_CATEGORIES
            ],
            duplicate_handling=self.duplicate_handling,
            solver_timeout_ms=self.solver_timeout_ms,
            max_attempts=max(self.pool_size * 20, self.pool_size + 20),
        )

    def to_attempt_budget(self) -> AttemptBudget:
        return AttemptBudget(
            max_target_model_calls=self.max_target_model_calls,
            max_auxiliary_calls=self.max_auxiliary_calls,
            max_solver_invocations=self.max_solver_invocations,
            max_generated_cases=self.pool_size,
        )


def proposed_pilot_config() -> PilotConfig:
    """Return the proposed pilot configuration awaiting approval."""

    return PilotConfig()


class PilotCaseEntry(FaultLineModel):
    case_id: str
    mutation_category: MutationCategory
    formal_verdict: FormalVerdict
    failure_signature: str
    generated_case: GeneratedCaseRecord


class PilotPlan(FaultLineModel):
    schema_version: str = PILOT_SCHEMA_VERSION
    pilot_id: str
    config: PilotConfig
    policy_id: str
    policy_version: str
    policy_hash: str
    dataset_id: str
    dataset_manifest_sha256: str
    source_summary: dict[str, Any]
    selected_verdict_counts: dict[str, int]
    selected_category_counts: dict[str, int]
    cases: list[PilotCaseEntry]
    selection_sha256: str
    status: Literal["proposed"] = "proposed"

    @model_validator(mode="after")
    def _validate_plan(self) -> "PilotPlan":
        if len(self.cases) != self.config.expected_case_count:
            raise ValueError("Pilot plan case count does not match the frozen config.")
        if any(
            item.generated_case.applicant_case is None
            for item in self.cases
        ):
            raise ValueError("Every pilot case must include an applicant case.")
        if any(
            item.generated_case.disposition != "verified"
            for item in self.cases
        ):
            raise ValueError("Pilot cases must be Z3-verified discovery cases.")
        expected_verdicts = {
            verdict.value: self.config.cases_per_verdict for verdict in FormalVerdict
        }
        if self.selected_verdict_counts != expected_verdicts:
            raise ValueError("Pilot plan must cover all four Z3 verdicts equally.")
        missing = set(self.config.mutation_categories) - {
            item.mutation_category for item in self.cases
        }
        if missing:
            raise ValueError(
                "Pilot plan does not cover enabled mutation categories: "
                + ", ".join(sorted(item.value for item in missing))
            )
        return self


def _compute_selection_sha256(
    config: PilotConfig,
    policy_hash: str,
    dataset_manifest_sha256: str,
    case_ids: list[str],
) -> str:
    import hashlib

    payload = {
        "schemaVersion": PILOT_SCHEMA_VERSION,
        "pilotId": config.pilot_id,
        "config": config.model_dump(by_alias=True, mode="json"),
        "policyHash": policy_hash,
        "datasetManifestSha256": dataset_manifest_sha256,
        "caseIds": case_ids,
    }
    compact = json.dumps(
        payload,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
    return hashlib.sha256(compact.encode("utf-8")).hexdigest()


def _select_cases(
    config: PilotConfig, result: DatasetResult
) -> list[GeneratedCaseRecord]:
    """Deterministically select balanced verdicts and all enabled categories."""

    verified = [
        item
        for item in result.verified_cases
        if item.applicant_case is not None and item.verdict is not None
    ]
    by_verdict: dict[FormalVerdict, list[GeneratedCaseRecord]] = {
        verdict: [] for verdict in FormalVerdict
    }
    for item in verified:
        assert item.verdict is not None
        by_verdict[item.verdict].append(item)

    for verdict, items in by_verdict.items():
        if len(items) < config.cases_per_verdict:
            raise PilotPlanError(
                f"Generated source pool has only {len(items)} {verdict.value} cases; "
                f"need {config.cases_per_verdict}. Increase pool_size or change seed."
            )

    quotas = {verdict: config.cases_per_verdict for verdict in FormalVerdict}
    selected: list[GeneratedCaseRecord] = []
    selected_ids: set[str] = set()

    def add(item: GeneratedCaseRecord) -> None:
        assert item.verdict is not None
        if item.case_id in selected_ids:
            return
        selected.append(item)
        selected_ids.add(item.case_id)
        quotas[item.verdict] -= 1

    # First pass: guarantee at least one selected case for every enabled category.
    for category in sorted(config.mutation_categories, key=lambda item: item.value):
        if any(item.mutation_category is category for item in selected):
            continue
        candidates = [
            item for item in verified if item.mutation_category is category
        ]
        for candidate in candidates:
            assert candidate.verdict is not None
            if quotas[candidate.verdict] > 0 and candidate.case_id not in selected_ids:
                add(candidate)
                break

    # Second pass: fill each verdict quota with round-robin category diversity.
    verdict_order = list(FormalVerdict)
    for verdict_index, verdict in enumerate(verdict_order):
        remaining = quotas[verdict]
        if remaining <= 0:
            continue
        buckets: dict[str, list[GeneratedCaseRecord]] = {}
        for item in by_verdict[verdict]:
            if item.case_id in selected_ids:
                continue
            buckets.setdefault(item.mutation_category.value, []).append(item)
        names = sorted(buckets)
        if not names:
            raise PilotPlanError(f"No unselected candidates remain for {verdict.value}.")
        offset = verdict_index % len(names)
        names = names[offset:] + names[:offset]
        while remaining > 0:
            progressed = False
            for name in names:
                if remaining <= 0:
                    break
                bucket = buckets[name]
                if not bucket:
                    continue
                add(bucket.pop(0))
                remaining -= 1
                progressed = True
            if not progressed:
                break
        if remaining > 0:
            raise PilotPlanError(
                f"Could not fill {verdict.value} quota; {remaining} case(s) short."
            )

    if len(selected) != config.expected_case_count:
        raise PilotPlanError("Selected pilot case count does not match the expected count.")
    missing = set(config.mutation_categories) - {
        item.mutation_category for item in selected
    }
    if missing:
        raise PilotPlanError(
            "Selected pilot cases do not cover enabled categories: "
            + ", ".join(sorted(item.value for item in missing))
        )
    return selected


def build_pilot_plan(config: PilotConfig | None = None) -> PilotPlan:
    """Build the deterministic discovery-only pilot plan without model calls."""

    resolved = config or proposed_pilot_config()
    policy = _POLICY_BY_ID.get(resolved.policy_id)
    if policy is None:  # pragma: no cover - validated by PilotConfig
        raise PilotConfigError(f"Unknown policy_id: {resolved.policy_id}.")
    result = generate_dataset(policy, resolved.to_generation_config())
    selected = _select_cases(resolved, result)
    case_ids = [item.case_id for item in selected]
    policy_hash = policy_sha256_value(policy)
    manifest_hash = result.manifest.manifest_sha256
    entries = [
        PilotCaseEntry(
            case_id=item.case_id,
            mutation_category=item.mutation_category,
            formal_verdict=item.verdict,  # type: ignore[arg-type]
            failure_signature=item.failure_signature,  # type: ignore[arg-type]
            generated_case=item,
        )
        for item in selected
    ]
    verdict_counts = {
        verdict.value: sum(
            1 for item in selected if item.verdict is verdict
        )
        for verdict in FormalVerdict
    }
    category_counts: dict[str, int] = {}
    for item in selected:
        key = item.mutation_category.value
        category_counts[key] = category_counts.get(key, 0) + 1
    return PilotPlan(
        pilot_id=resolved.pilot_id,
        config=resolved,
        policy_id=policy.policy_id,
        policy_version=policy.policy_version,
        policy_hash=policy_hash,
        dataset_id=result.dataset_id,
        dataset_manifest_sha256=manifest_hash,
        source_summary=result.summary.model_dump(by_alias=True, mode="json"),
        selected_verdict_counts=verdict_counts,
        selected_category_counts=dict(sorted(category_counts.items())),
        cases=entries,
        selection_sha256=_compute_selection_sha256(
            resolved, policy_hash, manifest_hash, case_ids
        ),
    )


# ---------------------------------------------------------------------------
# Resource measurement
# ---------------------------------------------------------------------------


class _WindowsMemoryStatus(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


class _WindowsFileTime(ctypes.Structure):
    _fields_ = [
        ("dwLowDateTime", ctypes.c_uint32),
        ("dwHighDateTime", ctypes.c_uint32),
    ]


def _filetime_to_int(value: _WindowsFileTime) -> int:
    return (int(value.dwHighDateTime) << 32) | int(value.dwLowDateTime)


class SystemResourceProbe:
    """System-wide CPU and RAM sampler using standard-library OS interfaces.

    Windows uses ``GetSystemTimes`` and ``GlobalMemoryStatusEx``. Linux reads
    ``/proc/stat`` and ``/proc/meminfo``. Other platforms return all-null
    measurements instead of inventing values.
    """

    def __init__(self) -> None:
        self._platform = (
            "windows" if sys.platform == "win32" else "linux" if sys.platform.startswith("linux") else "unsupported"
        )
        self._last_cpu: Optional[tuple[int, int, int]] = None
        self._last_cpu_clock: Optional[float] = None
        self._clock = time.monotonic

    def _windows_cpu_times(self) -> Optional[tuple[int, int, int]]:
        kernel32 = ctypes.windll.kernel32
        idle = _WindowsFileTime()
        kernel = _WindowsFileTime()
        user = _WindowsFileTime()
        if not kernel32.GetSystemTimes(
            ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)
        ):
            return None
        idle_time = _filetime_to_int(idle)
        kernel_time = _filetime_to_int(kernel)
        user_time = _filetime_to_int(user)
        # Windows kernel time includes idle time; total is kernel + user.
        total_time = kernel_time + user_time
        return (
            total_time,
            idle_time,
            0,
        )

    def _windows_memory(self) -> tuple[Optional[int], Optional[int], Optional[int]]:
        kernel32 = ctypes.windll.kernel32
        status = _WindowsMemoryStatus()
        status.dwLength = ctypes.sizeof(_WindowsMemoryStatus)
        if not kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
            return None, None, None
        total = int(status.ullTotalPhys)
        available = int(status.ullAvailPhys)
        if total <= 0:
            return None, None, None
        return total - available, available, total

    def _linux_cpu_times(self) -> Optional[tuple[int, int, int]]:
        try:
            with open("/proc/stat", "r", encoding="utf-8") as handle:
                line = handle.readline()
        except OSError:
            return None
        parts = line.split()
        if not parts or parts[0] != "cpu" or len(parts) < 5:
            return None
        values = [int(item) for item in parts[1:]]
        idle = values[3] + (values[4] if len(values) > 4 else 0)
        total = sum(values[:8])
        return total, idle, 0

    def _linux_memory(self) -> tuple[Optional[int], Optional[int], Optional[int]]:
        try:
            with open("/proc/meminfo", "r", encoding="utf-8") as handle:
                lines = handle.readlines()
        except OSError:
            return None, None, None
        values: dict[str, int] = {}
        for line in lines:
            key, _, rest = line.partition(":")
            parts = rest.strip().split()
            if parts:
                values[key.strip()] = int(parts[0]) * 1024
        total = values.get("MemTotal")
        available = values.get("MemAvailable")
        if total is None or available is None or total <= 0:
            return None, None, None
        return total - available, available, total

    def sample(
        self,
    ) -> tuple[
        Optional[float],
        Optional[int],
        Optional[int],
        Optional[int],
    ]:
        try:
            if self._platform == "windows":
                cpu_times = self._windows_cpu_times()
                used, available, total = self._windows_memory()
            elif self._platform == "linux":
                cpu_times = self._linux_cpu_times()
                used, available, total = self._linux_memory()
            else:
                return None, None, None, None
        except Exception:
            return None, None, None, None

        now = self._clock()
        cpu_percent: Optional[float] = None
        if cpu_times is not None:
            if self._last_cpu is not None and self._last_cpu_clock is not None:
                delta_total = cpu_times[0] - self._last_cpu[0]
                delta_idle = cpu_times[1] - self._last_cpu[1]
                if delta_total > 0:
                    cpu_percent = max(
                        0.0,
                        min(100.0, (delta_total - delta_idle) / delta_total * 100.0),
                    )
            self._last_cpu = cpu_times
            self._last_cpu_clock = now
        return cpu_percent, used, available, total


class ResourceSample(FaultLineModel):
    sample_index: int = Field(ge=1)
    elapsed_ms: int = Field(ge=0)
    cpu_percent: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    used_ram_bytes: Optional[int] = Field(default=None, ge=0)
    available_ram_bytes: Optional[int] = Field(default=None, ge=0)
    total_ram_bytes: Optional[int] = Field(default=None, ge=0)


class ResourceSummary(FaultLineModel):
    sample_count: int
    cpu_sample_count: int
    ram_sample_count: int
    avg_cpu_percent: Optional[float] = None
    max_cpu_percent: Optional[float] = None
    avg_used_ram_bytes: Optional[float] = None
    peak_used_ram_bytes: Optional[int] = None
    min_available_ram_bytes: Optional[int] = None
    total_ram_bytes: Optional[int] = None
    peak_ram_percent: Optional[float] = None


class ResourceSampler:
    """Background sampler with injectable probe for tests."""

    def __init__(
        self,
        *,
        interval_seconds: float = 0.5,
        probe: Callable[
            [], tuple[Optional[float], Optional[int], Optional[int], Optional[int]]
        ]
        | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._interval = interval_seconds
        self._probe = probe or SystemResourceProbe().sample
        self._clock = clock
        self._samples: list[ResourceSample] = []
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._started: Optional[float] = None

    def start(self) -> None:
        if self._thread is not None:
            raise RuntimeError("Resource sampler is already running.")
        self._samples = []
        self._stop_event.clear()
        self._started = self._clock()
        self._thread = threading.Thread(
            target=self._run, name="faultline-resource-sampler", daemon=True
        )
        self._thread.start()

    def _run(self) -> None:
        while not self._stop_event.wait(self._interval):
            self.take_sample()

    def take_sample(self) -> ResourceSample:
        clock_now = self._clock()
        elapsed_ms = (
            max(0, int(round((clock_now - self._started) * 1000)))
            if self._started is not None
            else 0
        )
        try:
            cpu, used, available, total = self._probe()
        except Exception:
            cpu, used, available, total = None, None, None, None
        with self._lock:
            sample = ResourceSample(
                sample_index=len(self._samples) + 1,
                elapsed_ms=elapsed_ms,
                cpu_percent=cpu,
                used_ram_bytes=used,
                available_ram_bytes=available,
                total_ram_bytes=total,
            )
            self._samples.append(sample)
            return sample

    def stop(self) -> tuple[ResourceSample, ...]:
        if self._thread is None:
            raise RuntimeError("Resource sampler is not running.")
        self._stop_event.set()
        self._thread.join(timeout=max(1.0, self._interval * 4))
        if self._thread.is_alive():  # pragma: no cover - defensive
            raise RuntimeError("Resource sampler thread did not stop.")
        self._thread = None
        self.take_sample()
        with self._lock:
            return tuple(self._samples)

    def samples(self) -> tuple[ResourceSample, ...]:
        with self._lock:
            return tuple(self._samples)


def summarize_resources(samples: Iterable[ResourceSample]) -> ResourceSummary:
    materialized = tuple(samples)
    cpu_values = [
        float(item.cpu_percent)
        for item in materialized
        if item.cpu_percent is not None
    ]
    used_values = [
        item.used_ram_bytes
        for item in materialized
        if item.used_ram_bytes is not None
    ]
    available_values = [
        item.available_ram_bytes
        for item in materialized
        if item.available_ram_bytes is not None
    ]
    totals = [
        item.total_ram_bytes
        for item in materialized
        if item.total_ram_bytes is not None
    ]
    peak_used = max(used_values) if used_values else None
    total_ram = max(totals) if totals else None
    peak_ram_percent = (
        peak_used / total_ram * 100.0
        if peak_used is not None and total_ram is not None and total_ram > 0
        else None
    )
    return ResourceSummary(
        sample_count=len(materialized),
        cpu_sample_count=len(cpu_values),
        ram_sample_count=len(used_values),
        avg_cpu_percent=_mean(cpu_values),
        max_cpu_percent=max(cpu_values) if cpu_values else None,
        avg_used_ram_bytes=_mean([float(item) for item in used_values]),
        peak_used_ram_bytes=peak_used,
        min_available_ram_bytes=min(available_values) if available_values else None,
        total_ram_bytes=total_ram,
        peak_ram_percent=peak_ram_percent,
    )


class ResourceThresholdCheck(FaultLineModel):
    check_id: str
    threshold: float
    observed: Optional[float] = None
    met: Optional[bool] = None
    label: Literal["proposed"] = "proposed"


class ResourceThresholdAssessment(FaultLineModel):
    checks: list[ResourceThresholdCheck]
    all_met: Optional[bool] = None
    label: Literal["proposed"] = "proposed"


def assess_resource_thresholds(
    summary: ResourceSummary, thresholds: PilotResourceThresholds
) -> ResourceThresholdAssessment:
    available_mb = (
        summary.min_available_ram_bytes / (1024 * 1024)
        if summary.min_available_ram_bytes is not None
        else None
    )
    checks = [
        ResourceThresholdCheck(
            check_id="peak_ram_percent",
            threshold=thresholds.max_peak_ram_percent,
            observed=summary.peak_ram_percent,
            met=(
                None
                if summary.peak_ram_percent is None
                else summary.peak_ram_percent <= thresholds.max_peak_ram_percent
            ),
        ),
        ResourceThresholdCheck(
            check_id="min_available_ram_mb",
            threshold=thresholds.min_available_ram_mb,
            observed=available_mb,
            met=(
                None
                if available_mb is None
                else available_mb >= thresholds.min_available_ram_mb
            ),
        ),
        ResourceThresholdCheck(
            check_id="avg_cpu_percent",
            threshold=thresholds.max_avg_cpu_percent,
            observed=summary.avg_cpu_percent,
            met=(
                None
                if summary.avg_cpu_percent is None
                else summary.avg_cpu_percent <= thresholds.max_avg_cpu_percent
            ),
        ),
    ]
    if any(item.met is False for item in checks):
        all_met: Optional[bool] = False
    elif any(item.met is None for item in checks):
        all_met = None
    else:
        all_met = True
    return ResourceThresholdAssessment(checks=checks, all_met=all_met)


# ---------------------------------------------------------------------------
# Metrics, runtime estimate, and failure investigation from raw evidence
# ---------------------------------------------------------------------------


class PilotMetrics(FaultLineModel):
    planned_cases: int
    evaluated_cases: int
    solver_uncertainty_count: int
    model_attempted_count: int
    parseable_decision_count: int
    correct_count: int
    wrong_valid_decision_count: int
    false_certainty_count: int
    malformed_response_count: int
    transport_error_count: int
    model_timeout_count: int
    decision_accuracy_numerator: int
    decision_accuracy_denominator: int
    decision_accuracy_rate: Optional[float] = None
    break_numerator: int
    break_denominator: int
    break_rate: Optional[float] = None
    false_certainty_rate: Optional[float] = None
    malformed_response_rate: Optional[float] = None
    total_model_latency_ms: Optional[int] = None
    mean_total_model_latency_ms: Optional[float] = None
    median_total_model_latency_ms: Optional[float] = None
    p95_total_model_latency_ms: Optional[float] = None
    latency_measurement_cases: int
    total_attempt_count: int
    retry_attempt_count: int
    total_prompt_eval_count: Optional[int] = None
    total_eval_count: Optional[int] = None
    eval_count_measurement_attempts: int
    verdict_counts: dict[str, int]
    category_counts: dict[str, int]
    outcome_counts: dict[str, int]


def _load_attempt_json(record: RawEvidenceRecord) -> list[dict[str, Any]]:
    if not record.raw_model_attempts_json:
        return []
    try:
        parsed = json.loads(record.raw_model_attempts_json)
    except json.JSONDecodeError:
        return []
    if not isinstance(parsed, list):
        return []
    return [item for item in parsed if isinstance(item, dict)]


def derive_pilot_metrics(
    records: Iterable[RawEvidenceRecord], *, planned_cases: int
) -> PilotMetrics:
    materialized = tuple(records)
    outcome_counts = {outcome.value: 0 for outcome in EvaluationOutcome}
    verdict_counts = {verdict.value: 0 for verdict in FormalVerdict}
    category_counts: dict[str, int] = {}
    solver_uncertainty = 0
    model_attempted = 0
    latencies: list[float] = []
    latency_sum = 0
    total_attempts = 0
    retry_attempts = 0
    prompt_tokens = 0
    eval_tokens = 0
    token_attempts = 0
    seen_prompt_token = False
    seen_eval_token = False

    for record in materialized:
        outcome = record.evaluation_outcome or "unrecorded"
        outcome_counts[outcome] = outcome_counts.get(outcome, 0) + 1
        if record.formal_verdict is not None:
            verdict_counts[record.formal_verdict.value] += 1
        category_counts[record.mutation_category] = (
            category_counts.get(record.mutation_category, 0) + 1
        )
        is_solver_uncertainty = outcome in (
            "solver_timeout",
            "solver_unknown",
            "solver_error",
        )
        if is_solver_uncertainty:
            solver_uncertainty += 1
        elif record.oracle_status == "verdict":
            model_attempted += 1
        total_attempts += int(record.attempt_count or 0)
        if record.transport_retry_used:
            retry_attempts += 1
        if record.total_model_latency_ms is not None:
            latencies.append(float(record.total_model_latency_ms))
            latency_sum += record.total_model_latency_ms
        attempts = _load_attempt_json(record)
        for attempt in attempts:
            prompt_count = attempt.get("promptEvalCount")
            eval_count = attempt.get("evalCount")
            if isinstance(prompt_count, int) and not isinstance(prompt_count, bool):
                prompt_tokens += prompt_count
                seen_prompt_token = True
            if isinstance(eval_count, int) and not isinstance(eval_count, bool):
                eval_tokens += eval_count
                seen_eval_token = True
            if (
                isinstance(prompt_count, int)
                and not isinstance(prompt_count, bool)
                and isinstance(eval_count, int)
                and not isinstance(eval_count, bool)
            ):
                token_attempts += 1

    correct = outcome_counts.get("correct", 0)
    wrong = outcome_counts.get("wrong_valid_decision", 0)
    false_certainty = outcome_counts.get("false_certainty", 0)
    malformed = outcome_counts.get("malformed_response", 0)
    transport = outcome_counts.get("transport_error", 0)
    model_timeout = outcome_counts.get("model_timeout", 0)
    parseable = correct + wrong + false_certainty
    accuracy_rate = correct / parseable if parseable > 0 else None
    break_numerator = model_attempted - correct
    break_denominator = model_attempted
    break_rate = (
        break_numerator / break_denominator if break_denominator > 0 else None
    )
    false_rate = (
        false_certainty / model_attempted if model_attempted > 0 else None
    )
    malformed_rate = (
        malformed / model_attempted if model_attempted > 0 else None
    )
    return PilotMetrics(
        planned_cases=planned_cases,
        evaluated_cases=len(materialized),
        solver_uncertainty_count=solver_uncertainty,
        model_attempted_count=model_attempted,
        parseable_decision_count=parseable,
        correct_count=correct,
        wrong_valid_decision_count=wrong,
        false_certainty_count=false_certainty,
        malformed_response_count=malformed,
        transport_error_count=transport,
        model_timeout_count=model_timeout,
        decision_accuracy_numerator=correct,
        decision_accuracy_denominator=parseable,
        decision_accuracy_rate=accuracy_rate,
        break_numerator=break_numerator,
        break_denominator=break_denominator,
        break_rate=break_rate,
        false_certainty_rate=false_rate,
        malformed_response_rate=malformed_rate,
        total_model_latency_ms=latency_sum if latencies else None,
        mean_total_model_latency_ms=_mean(latencies),
        median_total_model_latency_ms=(
            float(statistics.median(latencies)) if latencies else None
        ),
        p95_total_model_latency_ms=_percentile_nearest_rank(latencies, 0.95),
        latency_measurement_cases=len(latencies),
        total_attempt_count=total_attempts,
        retry_attempt_count=retry_attempts,
        total_prompt_eval_count=prompt_tokens if seen_prompt_token else None,
        total_eval_count=eval_tokens if seen_eval_token else None,
        eval_count_measurement_attempts=token_attempts,
        verdict_counts=dict(sorted(verdict_counts.items())),
        category_counts=dict(sorted(category_counts.items())),
        outcome_counts=outcome_counts,
    )


class RuntimeEstimatePoint(FaultLineModel):
    target_cases: int
    estimated_total_model_seconds: Optional[float] = None
    estimated_total_model_minutes: Optional[float] = None
    estimated_eval_count: Optional[float] = None


class RuntimeEstimate(FaultLineModel):
    basis_label: Literal["measured_pilot"] = "measured_pilot"
    basis_case_count: int
    basis_mean_total_model_latency_ms: Optional[float] = None
    basis_mean_eval_count_per_case: Optional[float] = None
    basis_retry_attempt_count: int
    assumptions: str
    points: list[RuntimeEstimatePoint]


def estimate_full_experiment_runtime(
    metrics: PilotMetrics, *, target_sizes: Iterable[int]
) -> RuntimeEstimate:
    basis_cases = metrics.evaluated_cases
    mean_ms = metrics.mean_total_model_latency_ms
    mean_tokens = (
        metrics.total_eval_count / basis_cases
        if metrics.total_eval_count is not None and basis_cases > 0
        else None
    )
    points: list[RuntimeEstimatePoint] = []
    for target in target_sizes:
        if mean_ms is None:
            seconds = None
            minutes = None
        else:
            seconds = mean_ms * target / 1000.0
            minutes = seconds / 60.0
        estimated_tokens = (
            mean_tokens * target if mean_tokens is not None else None
        )
        points.append(
            RuntimeEstimatePoint(
                target_cases=target,
                estimated_total_model_seconds=(
                    round(seconds, 1) if seconds is not None else None
                ),
                estimated_total_model_minutes=(
                    round(minutes, 2) if minutes is not None else None
                ),
                estimated_eval_count=(
                    round(estimated_tokens, 1)
                    if estimated_tokens is not None
                    else None
                ),
            )
        )
    return RuntimeEstimate(
        basis_case_count=basis_cases,
        basis_mean_total_model_latency_ms=mean_ms,
        basis_mean_eval_count_per_case=mean_tokens,
        basis_retry_attempt_count=metrics.retry_attempt_count,
        assumptions=(
            "Sequential local inference; linear extrapolation from measured pilot "
            "mean total model latency per evaluated case. Excludes solver and "
            "bookkeeping overhead. No wall-clock speedup is assumed."
        ),
        points=points,
    )


class PilotFailureDetail(FaultLineModel):
    case_id: str
    mutation_category: str
    formal_verdict: Optional[FormalVerdict] = None
    evaluation_outcome: str
    reasoning_failure_class: Optional[str] = None
    model_verdict: Optional[FormalVerdict] = None
    response_parse_status: Optional[str] = None
    attempt_count: int
    error_message: Optional[str] = None


class FailureInvestigation(FaultLineModel):
    failure_count: int
    solver_uncertainty_count: int
    by_outcome: dict[str, int]
    by_category: dict[str, int]
    by_formal_verdict: dict[str, int]
    by_reasoning_class: dict[str, int]
    failures: list[PilotFailureDetail]


_MODEL_FAILURE_OUTCOMES = frozenset(
    {
        "wrong_valid_decision",
        "false_certainty",
        "malformed_response",
        "transport_error",
        "model_timeout",
    }
)
_SOLVER_UNCERTAINTY_OUTCOMES = frozenset(
    {"solver_timeout", "solver_unknown", "solver_error"}
)


def investigate_pilot_failures(
    records: Iterable[RawEvidenceRecord],
) -> FailureInvestigation:
    by_outcome: dict[str, int] = {}
    by_category: dict[str, int] = {}
    by_verdict: dict[str, int] = {}
    by_reasoning: dict[str, int] = {}
    failures: list[PilotFailureDetail] = []
    solver_uncertainty = 0
    for record in records:
        outcome = record.evaluation_outcome or "unrecorded"
        if outcome in _SOLVER_UNCERTAINTY_OUTCOMES:
            solver_uncertainty += 1
            continue
        if outcome not in _MODEL_FAILURE_OUTCOMES:
            continue
        by_outcome[outcome] = by_outcome.get(outcome, 0) + 1
        by_category[record.mutation_category] = (
            by_category.get(record.mutation_category, 0) + 1
        )
        verdict_key = (
            record.formal_verdict.value
            if record.formal_verdict is not None
            else "none"
        )
        by_verdict[verdict_key] = by_verdict.get(verdict_key, 0) + 1
        if record.reasoning_failure_class is not None:
            by_reasoning[record.reasoning_failure_class] = (
                by_reasoning.get(record.reasoning_failure_class, 0) + 1
            )
        failures.append(
            PilotFailureDetail(
                case_id=record.case_id,
                mutation_category=record.mutation_category,
                formal_verdict=record.formal_verdict,
                evaluation_outcome=outcome,
                reasoning_failure_class=record.reasoning_failure_class,
                model_verdict=record.parsed_model_verdict,
                response_parse_status=record.response_parse_status,
                attempt_count=int(record.attempt_count or 0),
                error_message=record.error_message,
            )
        )
    return FailureInvestigation(
        failure_count=len(failures),
        solver_uncertainty_count=solver_uncertainty,
        by_outcome=dict(sorted(by_outcome.items())),
        by_category=dict(sorted(by_category.items())),
        by_formal_verdict=dict(sorted(by_verdict.items())),
        by_reasoning_class=dict(sorted(by_reasoning.items())),
        failures=failures,
    )


# ---------------------------------------------------------------------------
# Pilot execution
# ---------------------------------------------------------------------------


class PilotRunResult(FaultLineModel):
    schema_version: str = PILOT_SCHEMA_VERSION
    pilot_id: str
    status: Literal["complete"] = "complete"
    plan: PilotPlan
    started_at_iso: str
    finished_at_iso: str
    duration_ms: int
    model: OllamaModelInfo
    inference_settings: OllamaInferenceSettings
    budget_summary: dict[str, Any]
    metrics: PilotMetrics
    evaluations: list[CaseEvaluation]
    raw_evidence_records: list[RawEvidenceRecord]
    resource_summary: ResourceSummary
    resource_samples: list[ResourceSample]
    resource_threshold_assessment: ResourceThresholdAssessment
    runtime_estimate: RuntimeEstimate
    failure_investigation: FailureInvestigation

    @field_validator("started_at_iso", "finished_at_iso")
    @classmethod
    def _validate_time(cls, value: str) -> str:
        return _validate_timestamp(value)

    @model_validator(mode="after")
    def _validate_result(self) -> "PilotRunResult":
        if self.model.model_id != self.plan.config.model_id:
            raise ValueError("Pilot result model_id does not match the configuration.")
        if (
            self.plan.config.expected_model_digest is not None
            and self.model.digest != self.plan.config.expected_model_digest
        ):
            raise ValueError("Pilot result model digest does not match the pinned digest.")
        if self.inference_settings != self.plan.config.inference_settings:
            raise ValueError("Pilot result settings differ from the frozen configuration.")
        if len(self.raw_evidence_records) != self.plan.config.expected_case_count:
            raise ValueError("Pilot result must preserve one raw evidence record per case.")
        if len(self.evaluations) != len(self.raw_evidence_records):
            raise ValueError("Pilot result evaluations must match raw evidence count.")
        if any(
            item.experiment_id != self.pilot_id for item in self.raw_evidence_records
        ):
            raise ValueError("Pilot raw evidence must belong to the pilot experiment.")
        return self


def _approval_from_env() -> bool:
    return os.environ.get(PILOT_APPROVAL_ENV, "").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }


def _verify_model(
    config: PilotConfig, model: OllamaModelInfo, *, approved: bool
) -> None:
    if model.model_id != config.model_id:
        raise PilotModelMismatchError(
            f'Discovered model "{model.model_id}" does not match pinned pilot model '
            f'"{config.model_id}".'
        )
    if model.digest is None:
        raise PilotModelMismatchError(
            "The approved Ollama endpoint did not report an exact model digest."
        )
    if (
        config.expected_model_digest is not None
        and model.digest != config.expected_model_digest
    ):
        raise PilotModelMismatchError(
            f'Discovered digest "{model.digest}" does not match pinned digest '
            f'"{config.expected_model_digest}".'
        )
    _ = approved


def run_pilot(
    config: PilotConfig | None = None,
    *,
    approved: bool = False,
    adapter: OllamaProviderAdapter | None = None,
    model: OllamaModelInfo | None = None,
    output_dir: str | Path | None = None,
    secret_values: Iterable[str] = (),
    resource_probe: Callable[
        [], tuple[Optional[float], Optional[int], Optional[int], Optional[int]]
    ]
    | None = None,
) -> PilotRunResult:
    """Run the discovery-only pilot after explicit approval and preserve evidence.

    This function does not freeze the protocol. It always uses the frozen
    configuration snapshot for every case and rejects model identity mismatch
    before any target model call.
    """

    if not (approved or _approval_from_env()):
        raise PilotApprovalRequiredError(
            "Live pilot inference requires explicit approval. Set "
            f"{PILOT_APPROVAL_ENV}=true or call run_pilot(approved=True) only "
            "after the proposed configuration is approved."
        )
    resolved = config or proposed_pilot_config()
    plan = build_pilot_plan(resolved)
    policy = _POLICY_BY_ID[resolved.policy_id]
    resolved_adapter = adapter or OllamaProviderAdapter()
    access = resolved_adapter.access_decision
    if not getattr(access, "allowed", False):
        raise PilotConfigError("The configured Ollama adapter is not allowed.")
    if resolved_adapter.endpoint_url != resolved.inference_settings.endpoint_url:
        raise PilotConfigError(
            "Pilot inference_settings.endpoint_url must match the adapter endpoint."
        )

    resolved_model = model
    if resolved_model is None:
        models = resolved_adapter.discover_models()
        resolved_model = resolved_adapter.resolve_exact_model(
            resolved.model_id, models=models
        )
    _verify_model(resolved, resolved_model, approved=True)

    budget = resolved.to_attempt_budget()
    store = EvidenceStore()
    evaluations: list[CaseEvaluation] = []
    sampler = ResourceSampler(
        interval_seconds=resolved.resource_sample_interval_ms / 1000.0,
        probe=resource_probe,
    )
    started_at = _utc_now_iso()
    started_clock = time.monotonic()
    sampler.start()
    interrupted = False
    try:
        for entry in plan.cases:
            generated = entry.generated_case
            if generated.applicant_case is None:  # pragma: no cover - plan validated
                raise PilotPlanError("Pilot case is missing an applicant case.")
            if generated.disposition != "verified":  # pragma: no cover - plan validated
                raise PilotPlanError("Pilot case is not Z3-verified.")
            record = SyntheticCaseRecord(
                record_id=f"rec-{generated.case_id}",
                partition=DataPartition.DISCOVERY,
                applicant_case=generated.applicant_case,
            )
            evaluation = evaluate_case(
                policy,
                record,
                experiment_id=resolved.pilot_id,
                mutation_category=generated.mutation_category.value,
                adapter=resolved_adapter,
                model=resolved_model,
                budget=budget,
                inference_settings=resolved.inference_settings,
                distractors=generated.distractors,
                solver_timeout_ms=resolved.solver_timeout_ms,
                evidence_store=store,
                evidence_id=f"ev-{resolved.pilot_id}-{generated.case_id}",
            )
            evaluations.append(evaluation)
            latest_samples = sampler.samples()
            if latest_samples:
                last_sample = latest_samples[-1]
                if last_sample.available_ram_bytes is not None:
                    available_mb = last_sample.available_ram_bytes / (1024 * 1024)
                    if (
                        available_mb
                        < resolved.resource_thresholds.min_available_ram_mb
                    ):
                        raise PilotResourceLimitError(
                            f"Available RAM {available_mb:.0f} MiB is below the "
                            f"safety limit of "
                            f"{resolved.resource_thresholds.min_available_ram_mb:.0f} MiB."
                        )
    except (KeyboardInterrupt, PilotResourceLimitError):
        interrupted = True
        raise
    finally:
        samples = sampler.stop()
        finished_at = _utc_now_iso()
        duration_ms = max(0, int(round((time.monotonic() - started_clock) * 1000)))
        if interrupted and output_dir is not None:
            partial_dir = Path(output_dir)
            partial_dir.mkdir(parents=True, exist_ok=True)
            safe_id = re.sub(r"[^A-Za-z0-9._-]", "-", resolved.pilot_id)
            partial_path = partial_dir / f"{safe_id}.partial.json"
            partial_payload = [
                record.model_dump(by_alias=True, mode="json")
                for record in store.records()
            ]
            partial_path.write_text(
                dumps_sanitized_json(
                    partial_payload, secret_values, indent=2
                ),
                encoding="utf-8",
            )

    records = store.records()
    metrics = derive_pilot_metrics(records, planned_cases=resolved.expected_case_count)
    resource_summary = summarize_resources(samples)
    threshold_assessment = assess_resource_thresholds(
        resource_summary, resolved.resource_thresholds
    )
    runtime_estimate = estimate_full_experiment_runtime(
        metrics, target_sizes=resolved.runtime_estimate_sizes
    )
    failure_investigation = investigate_pilot_failures(records)
    result = PilotRunResult(
        pilot_id=resolved.pilot_id,
        plan=plan,
        started_at_iso=started_at,
        finished_at_iso=finished_at,
        duration_ms=duration_ms,
        model=resolved_model,
        inference_settings=resolved.inference_settings,
        budget_summary=budget.summary(),
        metrics=metrics,
        evaluations=evaluations,
        raw_evidence_records=list(records),
        resource_summary=resource_summary,
        resource_samples=list(samples),
        resource_threshold_assessment=threshold_assessment,
        runtime_estimate=runtime_estimate,
        failure_investigation=failure_investigation,
    )
    if output_dir is not None:
        write_pilot_result(result, output_dir=output_dir, secret_values=secret_values)
    return result


def write_pilot_result(
    result: PilotRunResult,
    *,
    output_dir: str | Path = PILOT_RESULTS_DIR,
    secret_values: Iterable[str] = (),
) -> Path:
    """Write the complete pilot result and raw evidence as redacted JSON."""

    directory = Path(output_dir)
    directory.mkdir(parents=True, exist_ok=True)
    safe_id = re.sub(r"[^A-Za-z0-9._-]", "-", result.pilot_id)
    path = directory / f"{safe_id}.json"
    payload = result.model_dump(by_alias=True, mode="json")
    text = dumps_sanitized_json(payload, secret_values, indent=2)
    path.write_text(text, encoding="utf-8")
    return path


def load_pilot_result(path: str | Path) -> PilotRunResult:
    """Load and re-validate a preserved pilot result file."""

    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return PilotRunResult.model_validate(data)


def assert_plan_held_out_isolated(plan: PilotPlan) -> None:
    """Re-check that no held-out lockbox case entered the pilot plan."""

    for entry in plan.cases:
        generated = entry.generated_case
        if generated.disposition != "verified":
            raise LockboxIsolationError("Pilot plan contains a non-verified case.")
        if generated.applicant_case is None:
            raise LockboxIsolationError("Pilot plan contains a case without facts.")
    if plan.config.partition is not DataPartition.DISCOVERY:
        raise LockboxIsolationError("Pilot plan must use the discovery partition.")


__all__ = [
    "FailureInvestigation",
    "PILOT_APPROVAL_ENV",
    "PILOT_RESULTS_DIR",
    "PILOT_SCHEMA_VERSION",
    "PROPOSED_CASE_COUNT",
    "PROPOSED_CASES_PER_VERDICT",
    "PROPOSED_GENERATION_SEED",
    "PROPOSED_MAX_SOLVER_INVOCATIONS",
    "PROPOSED_MAX_TARGET_MODEL_CALLS",
    "PROPOSED_MODEL_DIGEST",
    "PROPOSED_MODEL_ID",
    "PROPOSED_MUTATION_CATEGORIES",
    "PROPOSED_PILOT_ID",
    "PROPOSED_POOL_SIZE",
    "PROPOSED_RESOURCE_SAMPLE_INTERVAL_MS",
    "PROPOSED_RUNTIME_ESTIMATE_SIZES",
    "PilotApprovalRequiredError",
    "PilotCaseEntry",
    "PilotConfig",
    "PilotConfigError",
    "PilotFailureDetail",
    "PilotMetrics",
    "PilotModelMismatchError",
    "PilotPlan",
    "PilotPlanError",
    "PilotResourceThresholds",
    "PilotRunResult",
    "ResourceSample",
    "ResourceSampler",
    "ResourceSummary",
    "ResourceThresholdAssessment",
    "ResourceThresholdCheck",
    "RuntimeEstimate",
    "RuntimeEstimatePoint",
    "SystemResourceProbe",
    "assess_resource_thresholds",
    "assert_plan_held_out_isolated",
    "build_pilot_plan",
    "default_pilot_inference_settings",
    "derive_pilot_metrics",
    "estimate_full_experiment_runtime",
    "investigate_pilot_failures",
    "load_pilot_result",
    "proposed_pilot_config",
    "run_pilot",
    "summarize_resources",
    "write_pilot_result",
]
