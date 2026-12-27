"""Command-line interface for the P5 discovery-only pilot."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from .config import load_settings
from .ollama_adapter import OllamaProviderAdapter
from .pilot import (
    PILOT_APPROVAL_ENV,
    PILOT_RESULTS_DIR,
    PilotApprovalRequiredError,
    PilotConfigError,
    PilotModelMismatchError,
    PilotPlanError,
    PilotResourceLimitError,
    build_pilot_plan,
    proposed_pilot_config,
    run_pilot,
)


def plan_payload() -> dict[str, object]:
    config = proposed_pilot_config()
    plan = build_pilot_plan(config)
    return {
        "status": "proposed_awaiting_approval",
        "approvalEnv": PILOT_APPROVAL_ENV,
        "config": config.model_dump(by_alias=True, mode="json"),
        "plan": {
            "pilotId": plan.pilot_id,
            "policyId": plan.policy_id,
            "policyVersion": plan.policy_version,
            "policyHash": plan.policy_hash,
            "datasetId": plan.dataset_id,
            "datasetManifestSha256": plan.dataset_manifest_sha256,
            "selectionSha256": plan.selection_sha256,
            "selectedVerdictCounts": plan.selected_verdict_counts,
            "selectedCategoryCounts": plan.selected_category_counts,
            "cases": [
                {
                    "caseId": entry.case_id,
                    "mutationCategory": entry.mutation_category.value,
                    "formalVerdict": entry.formal_verdict.value,
                    "failureSignature": entry.failure_signature,
                }
                for entry in plan.cases
            ],
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--run",
        action="store_true",
        help="Run live local pilot inference. Requires explicit approval.",
    )
    parser.add_argument(
        "--output-dir",
        default=PILOT_RESULTS_DIR,
        help="Directory for preserved pilot result and raw evidence JSON.",
    )
    args = parser.parse_args(argv)

    if not args.run:
        print(json.dumps(plan_payload(), indent=2))
        return 0

    if os.environ.get(PILOT_APPROVAL_ENV, "").strip().lower() not in {
        "1",
        "true",
        "yes",
        "on",
    }:
        print(
            "Live pilot inference is blocked. Report and approve the proposed "
            f"configuration first, then set {PILOT_APPROVAL_ENV}=true.",
            file=sys.stderr,
        )
        return 2

    try:
        settings = load_settings()
        adapter = OllamaProviderAdapter(settings=settings)
        result = run_pilot(
            proposed_pilot_config(),
            approved=True,
            adapter=adapter,
            output_dir=args.output_dir,
            secret_values=settings.secret_values(),
        )
    except (
        PilotApprovalRequiredError,
        PilotConfigError,
        PilotModelMismatchError,
        PilotPlanError,
        PilotResourceLimitError,
    ) as exc:
        print(f"Pilot did not run: {exc}", file=sys.stderr)
        return 2

    print(
        json.dumps(
            {
                "status": result.status,
                "pilotId": result.pilot_id,
                "outputDir": str(Path(args.output_dir)),
                "modelId": result.model.model_id,
                "modelDigest": result.model.digest,
                "metrics": result.metrics.model_dump(by_alias=True, mode="json"),
                "resourceSummary": result.resource_summary.model_dump(
                    by_alias=True, mode="json"
                ),
                "runtimeEstimate": result.runtime_estimate.model_dump(
                    by_alias=True, mode="json"
                ),
                "failureInvestigation": result.failure_investigation.model_dump(
                    by_alias=True, mode="json"
                ),
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
