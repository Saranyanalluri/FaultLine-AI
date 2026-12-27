"""Deterministic statistical analysis helpers for FaultLine AI (P9).

All calculations use the Python standard library (``math`` and
``statistics.NormalDist``) so Windows CPU-only environments require no heavy
scientific dependencies. Insufficient evidence always returns ``None`` or
``status='unavailable'`` / ``'insufficient_sample'`` rather than fabricated
values.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from statistics import NormalDist
from typing import Literal, Optional

from pydantic import Field

from .policy import FaultLineModel

DEFAULT_CONFIDENCE_LEVEL = 0.95
DEFAULT_MIN_PAIRED_SAMPLE = 10
_STD_NORMAL = NormalDist()


def _require_non_negative_int(value: int, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} must be an integer.")
    if value < 0:
        raise ValueError(f"{name} must be non-negative.")
    return value


def _require_confidence(confidence: float) -> float:
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)):
        raise ValueError("confidence must be a finite number in (0, 1).")
    val = float(confidence)
    if not math.isfinite(val) or val <= 0.0 or val >= 1.0:
        raise ValueError("confidence must be strictly between 0 and 1.")
    return val


def _require_p_value(value: float, index: int) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"p_values[{index}] must be a number in [0, 1] or None.")
    val = float(value)
    if not math.isfinite(val) or val < 0.0 or val > 1.0:
        raise ValueError(f"p_values[{index}] must be finite and in [0, 1].")
    return val


def safe_rate_percent(
    numerator: int | None,
    denominator: int | None,
    *,
    decimals: int = 1,
) -> Optional[float]:
    """Compute percentage with explicit null semantics for zero denominators."""

    if numerator is None or denominator is None:
        return None
    num = _require_non_negative_int(numerator, "numerator")
    den = _require_non_negative_int(denominator, "denominator")
    if den == 0:
        return None
    if num > den:
        raise ValueError("numerator must not exceed denominator.")
    return round((num / den) * 100.0, decimals)


def percentage_point_delta(
    after_percent: float | None,
    before_percent: float | None,
    *,
    decimals: int = 1,
) -> Optional[float]:
    """Signed percentage-point change without clamping negative values."""

    if after_percent is None or before_percent is None:
        return None
    if not (math.isfinite(after_percent) and math.isfinite(before_percent)):
        raise ValueError("Percentages must be finite numbers.")
    return round(after_percent - before_percent, decimals)


def wilson_score_interval(
    successes: int,
    total: int,
    *,
    confidence: float = DEFAULT_CONFIDENCE_LEVEL,
) -> Optional[tuple[float, float]]:
    """Two-sided Wilson score confidence interval for a binomial proportion.

    Returns ``(lower, upper)`` in ``[0.0, 1.0]``, or ``None`` when ``total == 0``.
    """

    k = _require_non_negative_int(successes, "successes")
    n = _require_non_negative_int(total, "total")
    conf = _require_confidence(confidence)
    if n == 0:
        return None
    if k > n:
        raise ValueError("successes must not exceed total.")

    z = _STD_NORMAL.inv_cdf(1.0 - (1.0 - conf) / 2.0)
    z2 = z * z
    p_hat = k / n
    denom = 1.0 + z2 / n
    center = (p_hat + z2 / (2.0 * n)) / denom
    half_width = (z / denom) * math.sqrt((p_hat * (1.0 - p_hat) + z2 / (4.0 * n)) / n)
    lower = 0.0 if k == 0 else max(0.0, center - half_width)
    upper = 1.0 if k == n else min(1.0, center + half_width)
    return (lower, upper)


def _binomial_tail_two_sided(k: int, n: int) -> float:
    """Exact two-sided Binomial(n, 0.5) p-value using log-gamma stability."""

    log_two_pow_n = n * math.log(2.0)
    log_n_fact = math.lgamma(n + 1)
    tail = 0.0
    for i in range(0, k + 1):
        log_prob = log_n_fact - math.lgamma(i + 1) - math.lgamma(n - i + 1) - log_two_pow_n
        tail += math.exp(log_prob)
    return min(1.0, 2.0 * tail)


def mcnemar_exact_test(fixed: int, regressed: int) -> Optional[float]:
    """Two-sided exact McNemar test p-value for paired binary outcomes.

    Uses the exact Binomial(fixed + regressed, 0.5) tail for up to 1,000
    discordant pairs, and continuity-corrected normal approximation beyond that.
    Returns ``None`` when there are zero discordant pairs (``fixed + regressed == 0``)
    so no p-value is fabricated from absent signal.
    """

    b = _require_non_negative_int(fixed, "fixed")
    c = _require_non_negative_int(regressed, "regressed")
    n = b + c
    if n == 0:
        return None
    if n <= 1000:
        return _binomial_tail_two_sided(min(b, c), n)
    # Large-sample continuity-corrected normal approximation.
    z = (abs(b - c) - 1.0) / math.sqrt(n)
    if z <= 0.0:
        return 1.0
    return min(1.0, math.erfc(z / math.sqrt(2.0)))


def paired_proportion_difference_ci(
    both_correct: int,
    fixed: int,
    regressed: int,
    both_incorrect: int,
    *,
    confidence: float = DEFAULT_CONFIDENCE_LEVEL,
) -> Optional[tuple[float, float]]:
    """Wald confidence interval (in percentage points) for paired proportion diff.

    Computes the interval for ``P(guided correct) - P(baseline correct)``
    expressed in percentage points ``[-100, 100]``. Returns ``None`` when
    ``paired_scored == 0``.
    """

    a = _require_non_negative_int(both_correct, "both_correct")
    b = _require_non_negative_int(fixed, "fixed")
    c = _require_non_negative_int(regressed, "regressed")
    d = _require_non_negative_int(both_incorrect, "both_incorrect")
    conf = _require_confidence(confidence)
    n = a + b + c + d
    if n == 0:
        return None

    diff = (b - c) / n
    variance = max(0.0, ((b + c) - ((b - c) ** 2) / n) / (n * n))
    se = math.sqrt(variance)
    z = _STD_NORMAL.inv_cdf(1.0 - (1.0 - conf) / 2.0)
    lower = max(-100.0, (diff - z * se) * 100.0)
    upper = min(100.0, (diff + z * se) * 100.0)
    return (round(lower, 2), round(upper, 2))


def holm_bonferroni_correction(p_values: Sequence[float | None]) -> list[Optional[float]]:
    """Holm-Bonferroni step-down family-wise error rate adjustment.

    ``None`` entries are preserved in-place and excluded from the hypothesis count.
    """

    indexed = [
        (idx, _require_p_value(val, idx))
        for idx, val in enumerate(p_values)
        if val is not None
    ]
    m = len(indexed)
    result: list[Optional[float]] = [None] * len(p_values)
    if m == 0:
        return result

    ordered = sorted(indexed, key=lambda item: item[1])
    running_max = 0.0
    for rank, (orig_idx, p_val) in enumerate(ordered):
        adjusted = min(1.0, (m - rank) * p_val)
        running_max = max(running_max, adjusted)
        result[orig_idx] = min(1.0, round(running_max, 6))
    return result


def benjamini_hochberg_correction(p_values: Sequence[float | None]) -> list[Optional[float]]:
    """Benjamini-Hochberg false discovery rate (FDR) adjustment.

    ``None`` entries are preserved in-place and excluded from the hypothesis count.
    """

    indexed = [
        (idx, _require_p_value(val, idx))
        for idx, val in enumerate(p_values)
        if val is not None
    ]
    m = len(indexed)
    result: list[Optional[float]] = [None] * len(p_values)
    if m == 0:
        return result

    ordered = sorted(indexed, key=lambda item: item[1])
    adjusted_values = [0.0] * m
    running_min = 1.0
    for rank_rev in range(m - 1, -1, -1):
        rank = rank_rev + 1
        p_val = ordered[rank_rev][1]
        q_val = min(1.0, (m / rank) * p_val)
        running_min = min(running_min, q_val)
        adjusted_values[rank_rev] = min(1.0, round(running_min, 6))

    for (orig_idx, _), q_val in zip(ordered, adjusted_values, strict=True):
        result[orig_idx] = q_val
    return result


class RateWithInterval(FaultLineModel):
    """Transparent proportion summary with denominator and Wilson CI."""

    metric_id: str
    label: str
    numerator: int
    denominator: int
    rate: Optional[float] = None
    percent: Optional[float] = None
    confidence_level_percent: float = 95.0
    ci_lower_percent: Optional[float] = None
    ci_upper_percent: Optional[float] = None
    available: bool = False
    note: str = ""


def summarize_rate_with_ci(
    metric_id: str,
    label: str,
    numerator: int,
    denominator: int,
    *,
    confidence: float = DEFAULT_CONFIDENCE_LEVEL,
    note: str = "",
) -> RateWithInterval:
    """Summarize a binary rate with explicit denominator and Wilson CI."""

    num = _require_non_negative_int(numerator, "numerator")
    den = _require_non_negative_int(denominator, "denominator")
    conf = _require_confidence(confidence)
    if den == 0:
        return RateWithInterval(
            metric_id=metric_id,
            label=label,
            numerator=num,
            denominator=0,
            rate=None,
            percent=None,
            confidence_level_percent=round(conf * 100.0, 1),
            ci_lower_percent=None,
            ci_upper_percent=None,
            available=False,
            note=note or "Unavailable because the scored denominator is 0.",
        )
    if num > den:
        raise ValueError("numerator must not exceed denominator.")
    interval = wilson_score_interval(num, den, confidence=conf)
    assert interval is not None
    return RateWithInterval(
        metric_id=metric_id,
        label=label,
        numerator=num,
        denominator=den,
        rate=round(num / den, 6),
        percent=round((num / den) * 100.0, 1),
        confidence_level_percent=round(conf * 100.0, 1),
        ci_lower_percent=round(interval[0] * 100.0, 1),
        ci_upper_percent=round(interval[1] * 100.0, 1),
        available=True,
        note=note or f"{num} / {den} scored observations (Wilson {conf * 100:.0f}% CI).",
    )


class TransferStatisticalSummary(FaultLineModel):
    """Matches frontend ``TransferStatisticalEvidence`` contract."""

    status: Literal["available", "unavailable", "insufficient_sample"]
    test_name: Optional[str] = None
    p_value: Optional[float] = None
    confidence_level_percent: Optional[float] = None
    ci_lower_pp: Optional[float] = None
    ci_upper_pp: Optional[float] = None
    effect_size_label: Optional[str] = None
    note: str


def compute_transfer_statistical_evidence(
    *,
    both_correct: int,
    fixed_by_guidance: int,
    regressed_by_guidance: int,
    both_incorrect: int,
    min_paired_sample: int = DEFAULT_MIN_PAIRED_SAMPLE,
    confidence: float = DEFAULT_CONFIDENCE_LEVEL,
) -> TransferStatisticalSummary:
    """Compute paired statistical evidence for a 2x2 held-out transfer matrix."""

    a = _require_non_negative_int(both_correct, "both_correct")
    b = _require_non_negative_int(fixed_by_guidance, "fixed_by_guidance")
    c = _require_non_negative_int(regressed_by_guidance, "regressed_by_guidance")
    d = _require_non_negative_int(both_incorrect, "both_incorrect")
    conf = _require_confidence(confidence)
    min_n = _require_non_negative_int(min_paired_sample, "min_paired_sample")

    paired_scored = a + b + c + d
    if paired_scored == 0 or paired_scored < min_n:
        return TransferStatisticalSummary(
            status="insufficient_sample",
            test_name="Exact McNemar two-sided test",
            p_value=None,
            confidence_level_percent=None,
            ci_lower_pp=None,
            ci_upper_pp=None,
            effect_size_label=None,
            note=(
                f"Paired sample size ({paired_scored}) is below the minimum threshold "
                f"({min_n}) for inferential testing; descriptive counts only."
            ),
        )

    p_val = mcnemar_exact_test(b, c)
    ci = paired_proportion_difference_ci(a, b, c, d, confidence=conf)
    delta_pp = round(((b - c) / paired_scored) * 100.0, 1)

    if p_val is None:
        return TransferStatisticalSummary(
            status="unavailable",
            test_name="Exact McNemar two-sided test",
            p_value=None,
            confidence_level_percent=round(conf * 100.0, 1),
            ci_lower_pp=ci[0] if ci else None,
            ci_upper_pp=ci[1] if ci else None,
            effect_size_label=f"{delta_pp:+.1f} pp (0 discordant pairs)",
            note=(
                f"Zero discordant pairs out of {paired_scored} paired scored cases; "
                "exact McNemar p-value is unavailable."
            ),
        )

    # Cohen's g-like descriptive label on discordant pairs (b / (b + c) - 0.5).
    odds_ratio_note = (
        f"{b} fixed vs. {c} regressed ({delta_pp:+.1f} pp, n={paired_scored})"
    )
    return TransferStatisticalSummary(
        status="available",
        test_name="Exact McNemar two-sided test"
        if (b + c) <= 1000
        else "McNemar continuity-corrected test",
        p_value=round(p_val, 6),
        confidence_level_percent=round(conf * 100.0, 1),
        ci_lower_pp=ci[0] if ci else None,
        ci_upper_pp=ci[1] if ci else None,
        effect_size_label=odds_ratio_note,
        note=(
            f"Computed from {paired_scored} paired scored cases "
            f"({b} fixed, {c} regressed; Wilson/Wald {conf * 100:.0f}% CI)."
        ),
    )


class CoreExperimentStatistics(FaultLineModel):
    """Unified descriptive and interval summary for core FaultLine metrics."""

    break_rate: RateWithInterval
    false_certainty_rate: RateWithInterval
    unique_failure_signatures: int
    correction_success_rate: RateWithInterval
    transfer_delta_pp: Optional[float] = None
    transfer_ci_lower_pp: Optional[float] = None
    transfer_ci_upper_pp: Optional[float] = None
    transfer_p_value: Optional[float] = None
    sample_sizes: dict[str, int] = Field(default_factory=dict)


def compute_core_experiment_stats(
    *,
    attempted_cases: int,
    broken_cases: int,
    false_certainty_cases: int,
    unique_failure_signatures: int,
    correction_scored_cases: int,
    correction_success_cases: int,
    transfer_both_correct: int = 0,
    transfer_fixed: int = 0,
    transfer_regressed: int = 0,
    transfer_both_incorrect: int = 0,
    confidence: float = DEFAULT_CONFIDENCE_LEVEL,
    min_paired_sample: int = DEFAULT_MIN_PAIRED_SAMPLE,
) -> CoreExperimentStatistics:
    """Compute core metrics with transparent denominators and confidence intervals."""

    unique_sigs = _require_non_negative_int(
        unique_failure_signatures, "unique_failure_signatures"
    )
    transfer_summary = compute_transfer_statistical_evidence(
        both_correct=transfer_both_correct,
        fixed_by_guidance=transfer_fixed,
        regressed_by_guidance=transfer_regressed,
        both_incorrect=transfer_both_incorrect,
        confidence=confidence,
        min_paired_sample=min_paired_sample,
    )
    paired_n = (
        transfer_both_correct
        + transfer_fixed
        + transfer_regressed
        + transfer_both_incorrect
    )
    delta_pp = (
        round(((transfer_fixed - transfer_regressed) / paired_n) * 100.0, 1)
        if paired_n > 0
        else None
    )
    return CoreExperimentStatistics(
        break_rate=summarize_rate_with_ci(
            "reasoning_break_rate",
            "Reasoning break rate",
            broken_cases,
            attempted_cases,
            confidence=confidence,
        ),
        false_certainty_rate=summarize_rate_with_ci(
            "false_certainty_rate",
            "False certainty rate",
            false_certainty_cases,
            attempted_cases,
            confidence=confidence,
        ),
        unique_failure_signatures=unique_sigs,
        correction_success_rate=summarize_rate_with_ci(
            "correction_success_rate",
            "Correction success rate",
            correction_success_cases,
            correction_scored_cases,
            confidence=confidence,
        ),
        transfer_delta_pp=delta_pp,
        transfer_ci_lower_pp=transfer_summary.ci_lower_pp,
        transfer_ci_upper_pp=transfer_summary.ci_upper_pp,
        transfer_p_value=transfer_summary.p_value,
        sample_sizes={
            "attemptedCases": attempted_cases,
            "correctionScoredCases": correction_scored_cases,
            "transferPairedScoredCases": paired_n,
        },
    )


__all__ = [
    "DEFAULT_CONFIDENCE_LEVEL",
    "DEFAULT_MIN_PAIRED_SAMPLE",
    "CoreExperimentStatistics",
    "RateWithInterval",
    "TransferStatisticalSummary",
    "benjamini_hochberg_correction",
    "compute_core_experiment_stats",
    "compute_transfer_statistical_evidence",
    "holm_bonferroni_correction",
    "mcnemar_exact_test",
    "paired_proportion_difference_ci",
    "percentage_point_delta",
    "safe_rate_percent",
    "summarize_rate_with_ci",
    "wilson_score_interval",
]
