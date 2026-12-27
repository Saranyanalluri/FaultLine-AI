"""P3 tests for acceptance criteria P3.1, P3.2, and P3.3."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from faultline_backend import (
    EvidenceNotFoundError,
    EvidenceStore,
    ExperimentProtocolRecord,
    FormalVerdict,
    PilotStatus,
    ProposedThreshold,
    ProspectiveChangeError,
    ProspectiveChangeLog,
    ProspectiveChangeRecord,
    ProtocolFreezeError,
    ProviderAccessDecision,
    ProviderApprovalRecord,
    ProviderDescriptor,
    ProviderServiceKind,
    RawEvidenceRecord,
    assert_provider_allowed,
    create_protocol_record,
    derive_metrics_from_raw_evidence,
    evaluate_provider_access,
    freeze_after_pilot,
    load_settings,
    mark_pilot_complete,
    mark_pilot_running,
)


# ---------------------------------------------------------------------------
# P3.1: prospective changes and raw evidence recomputation
# ---------------------------------------------------------------------------


def test_prospective_changes_must_be_recorded_before_affected_experiment():
    log = ProspectiveChangeLog()
    change = ProspectiveChangeRecord(
        change_id="chg-001",
        description="Record the prompt template change before experiment exp-1.",
        scope="prompt_template",
        affected_experiment_ids=["exp-1"],
        recorded_at_iso="2026-12-24T00:00:00Z",
    )
    stored = log.record(change)
    assert stored.change_id == "chg-001"
    assert len(log) == 1
    with pytest.raises(ProspectiveChangeError):
        log.record(change)

    verified = log.validate_before_experiment(
        "exp-1",
        "2026-12-25T00:00:00Z",
        required_change_ids=["chg-001"],
    )
    assert [item.change_id for item in verified] == ["chg-001"]

    returned = log.get("chg-001")
    returned.description = "mutated caller copy"
    assert log.get("chg-001").description == change.description
    assert log.records()[0].description == change.description

    late_log = ProspectiveChangeLog(
        [
            ProspectiveChangeRecord(
                change_id="chg-late",
                description="Late prospective change record.",
                scope="policy",
                affected_experiment_ids=["exp-1"],
                recorded_at_iso="2026-12-25T00:00:01Z",
            )
        ]
    )
    with pytest.raises(ProspectiveChangeError):
        late_log.validate_before_experiment(
            "exp-1",
            "2026-12-25T00:00:00Z",
            required_change_ids=["chg-late"],
        )

    with pytest.raises(ProspectiveChangeError):
        log.validate_before_experiment(
            "exp-1",
            "2026-12-25T00:00:00Z",
            required_change_ids=["missing-change"],
        )
    with pytest.raises(ProspectiveChangeError):
        log.validate_before_experiment(
            "exp-2",
            "2026-12-25T00:00:00Z",
            required_change_ids=["chg-001"],
        )


def test_raw_evidence_store_preserves_inputs_and_recomputes_metrics_exactly():
    def make_record(
        evidence_id: str,
        *,
        oracle_status: str | None,
        verdict: FormalVerdict | None = None,
        experiment_id: str = "exp-1",
    ) -> RawEvidenceRecord:
        return RawEvidenceRecord(
            evidence_id=evidence_id,
            experiment_id=experiment_id,
            case_id=f"case-{evidence_id}",
            mutation_category="missing_information",
            policy_id="scholarship-basic-v1",
            policy_version="1.0.0",
            policy_hash="a" * 64,
            prompt_template_version="backend-scored-v1.0",
            prompt_text="[POLICY] raw prompt text",
            raw_model_response_text='{"verdict":"ELIGIBLE"}',
            solver_query_a_status="SAT" if oracle_status == "verdict" else oracle_status,
            solver_query_b_status="UNSAT" if oracle_status == "verdict" else oracle_status,
            oracle_status=oracle_status,  # type: ignore[arg-type]
            formal_verdict=verdict,
            raw_solver_result_json='{"status":"raw"}',
            recorded_at_iso="2026-12-25T00:00:00Z",
        )

    records = [
        make_record("e1", oracle_status="verdict", verdict=FormalVerdict.ELIGIBLE),
        make_record("e2", oracle_status="verdict", verdict=FormalVerdict.NOT_ELIGIBLE),
        make_record("e3", oracle_status="timeout"),
        make_record("e4", oracle_status="unknown"),
        make_record("e5", oracle_status="error"),
        make_record("e6", oracle_status=None),
        make_record(
            "e7",
            oracle_status="verdict",
            verdict=FormalVerdict.ELIGIBLE,
            experiment_id="exp-2",
        ),
    ]
    store = EvidenceStore(records)
    assert len(store) == 7

    metrics = store.recompute_metrics()
    assert metrics.total_records == 7
    assert metrics.verified_records == 3
    assert metrics.unscored_records == 3
    assert metrics.not_executed_records == 1
    assert metrics.verdict_counts == {
        "ELIGIBLE": 2,
        "NOT_ELIGIBLE": 1,
        "UNDETERMINABLE": 0,
        "CONTRADICTORY": 0,
    }
    assert metrics.oracle_status_counts == {
        "verdict": 3,
        "timeout": 1,
        "unknown": 1,
        "error": 1,
        "not_executed": 1,
    }
    assert store.recompute_metrics("exp-1").total_records == 6
    assert store.recompute_metrics("exp-1").verified_records == 2
    assert derive_metrics_from_raw_evidence(store.records()) == metrics
    assert [item.evidence_id for item in store.records_for_experiment("exp-2")] == ["e7"]

    first = store.get("e1")
    first.raw_model_response_text = "changed by caller"
    assert store.get("e1").raw_model_response_text == '{"verdict":"ELIGIBLE"}'
    assert store.get("e1").prompt_text == "[POLICY] raw prompt text"
    assert store.get("e1").recorded_at_iso == "2026-12-25T00:00:00Z"
    with pytest.raises(EvidenceNotFoundError):
        store.get("missing-evidence")
    with pytest.raises(ValueError):
        store.store(make_record("e1", oracle_status=None))

    with pytest.raises(ValidationError):
        make_record("bad-verdict-status", oracle_status="verdict", verdict=None)
    with pytest.raises(ValidationError):
        make_record("bad-timeout-verdict", oracle_status="timeout", verdict=FormalVerdict.ELIGIBLE)


# ---------------------------------------------------------------------------
# P3.2: protocol freeze and proposed labels
# ---------------------------------------------------------------------------


def test_protocol_stays_pending_with_proposed_labels_until_pilot_completion():
    protocol = create_protocol_record(
        "faultline-p3-protocol",
        proposed_thresholds=[
            ProposedThreshold(
                threshold_id="proposed-timeout-rate",
                description="Illustrative proposed timeout rate threshold; not measured.",
                value="0.05",
            )
        ],
    )
    assert protocol.pilot_status is PilotStatus.NOT_STARTED
    assert protocol.freeze_status == "pending"
    assert not protocol.is_frozen
    assert protocol.exact_model_ids is None
    assert protocol.benchmark_size is None
    assert protocol.frozen_at_iso is None
    assert protocol.proposed_thresholds[0].label == "proposed"
    assert protocol.illustrative_data_label == "illustrative"
    assert protocol.has_proposed_label

    with pytest.raises(ProtocolFreezeError):
        freeze_after_pilot(
            protocol,
            exact_model_ids=["qwen2.5:3b"],
            benchmark_size=100,
            frozen_at_iso="2026-12-25T00:00:00Z",
        )

    running = mark_pilot_running(protocol)
    assert running.pilot_status is PilotStatus.RUNNING
    with pytest.raises(ProtocolFreezeError):
        freeze_after_pilot(
            running,
            exact_model_ids=["qwen2.5:3b"],
            benchmark_size=100,
            frozen_at_iso="2026-12-25T00:00:00Z",
        )

    complete = mark_pilot_complete(running)
    assert complete.pilot_status is PilotStatus.COMPLETE
    frozen = freeze_after_pilot(
        complete,
        exact_model_ids=["qwen2.5:3b", "llama3.2:3b"],
        benchmark_size=240,
        frozen_at_iso="2026-12-25T01:00:00Z",
        freeze_note="Pilot complete; benchmark sizes fixed.",
    )
    assert frozen.is_frozen
    assert frozen.freeze_status == "frozen"
    assert frozen.exact_model_ids == ["qwen2.5:3b", "llama3.2:3b"]
    assert frozen.benchmark_size == 240
    assert frozen.frozen_at_iso == "2026-12-25T01:00:00Z"
    assert frozen.proposed_thresholds[0].label == "proposed"
    assert frozen.illustrative_data_label == "illustrative"
    assert frozen.has_proposed_label

    with pytest.raises(ProtocolFreezeError):
        mark_pilot_running(frozen)
    with pytest.raises(ProtocolFreezeError):
        freeze_after_pilot(
            frozen,
            exact_model_ids=["another-model:1b"],
            benchmark_size=10,
            frozen_at_iso="2026-12-25T02:00:00Z",
        )


def test_protocol_rejects_non_exact_models_bad_sizes_and_unlabelled_thresholds():
    complete = mark_pilot_complete(create_protocol_record("protocol-validation"))
    for non_exact in ("latest", "unknown", "any", "*", "", "model with spaces"):
        with pytest.raises(ValidationError):
            freeze_after_pilot(
                complete,
                exact_model_ids=[non_exact],
                benchmark_size=10,
                frozen_at_iso="2026-12-25T00:00:00Z",
            )
    with pytest.raises(ValidationError):
        freeze_after_pilot(
            complete,
            exact_model_ids=["qwen2.5:3b"],
            benchmark_size=0,
            frozen_at_iso="2026-12-25T00:00:00Z",
        )
    with pytest.raises(ValidationError):
        freeze_after_pilot(
            complete,
            exact_model_ids=["qwen2.5:3b"],
            benchmark_size=10,
            frozen_at_iso="2026-12-25 00:00:00",
        )
    with pytest.raises(ValidationError):
        create_protocol_record("pending-with-model").model_copy(
            update={"exact_model_ids": ["qwen2.5:3b"]}
        ).model_validate(
            {
                **create_protocol_record("pending-with-model").model_dump(
                    by_alias=True, exclude_none=False
                ),
                "exactModelIds": ["qwen2.5:3b"],
            }
        )
    with pytest.raises(ValidationError):
        ProposedThreshold.model_validate(
            {
                "thresholdId": "measured-threshold",
                "description": "Unlabelled threshold must be rejected.",
                "value": "0.1",
                "label": "measured",
            }
        )
    with pytest.raises(ValidationError):
        ExperimentProtocolRecord(
            protocol_id="bad-label",
            illustrative_data_label="measured",  # type: ignore[arg-type]
        )


# ---------------------------------------------------------------------------
# P3.3: provider access rules
# ---------------------------------------------------------------------------


def test_local_ollama_endpoints_are_allowed_without_extra_approval():
    for url in (
        "http://127.0.0.1:11434",
        "http://localhost:11434",
        "http://[::1]:11434",
    ):
        descriptor = ProviderDescriptor(
            provider_id="ollama",
            kind=ProviderServiceKind.LOCAL_OLLAMA,
            endpoint_url=url,
        )
        decision = evaluate_provider_access(descriptor)
        assert isinstance(decision, ProviderAccessDecision)
        assert decision.allowed is True
        assert decision.service_kind is ProviderServiceKind.LOCAL_OLLAMA
        assert decision.requires_approval is False
        assert decision.approval_id is None
        assert assert_provider_allowed(descriptor).allowed is True


def test_remote_ollama_requires_exact_recorded_host_and_provider_approval():
    remote = ProviderDescriptor(
        provider_id="ollama",
        kind=ProviderServiceKind.REMOTE_OLLAMA,
        endpoint_url="https://gpu.research.example:11434",
    )
    denied = evaluate_provider_access(remote)
    assert denied.allowed is False
    assert denied.requires_approval is True
    assert denied.approval_id is None
    with pytest.raises(PermissionError):
        assert_provider_allowed(remote)

    matching = ProviderApprovalRecord(
        approval_id="approval-remote-ollama-1",
        provider_id="ollama",
        scope="remote_ollama_endpoint",
        endpoint_host="gpu.research.example",
        approval_note="Specific recorded approval for the remote Ollama endpoint.",
    )
    allowed = evaluate_provider_access(remote, [matching])
    assert allowed.allowed is True
    assert allowed.requires_approval is True
    assert allowed.approval_id == matching.approval_id

    wrong_host = ProviderApprovalRecord(
        approval_id="approval-wrong-host",
        provider_id="ollama",
        scope="remote_ollama_endpoint",
        endpoint_host="other.research.example",
        approval_note="Approval for a different host must not apply.",
    )
    assert evaluate_provider_access(remote, [wrong_host]).allowed is False

    wrong_provider = ProviderApprovalRecord(
        approval_id="approval-wrong-provider",
        provider_id="other-ollama",
        scope="remote_ollama_endpoint",
        endpoint_host="gpu.research.example",
        approval_note="Approval for another provider must not apply.",
    )
    assert evaluate_provider_access(remote, [wrong_provider]).allowed is False

    with pytest.raises(ValidationError):
        ProviderApprovalRecord(
            approval_id="missing-host",
            provider_id="ollama",
            scope="remote_ollama_endpoint",
            endpoint_host=None,
            approval_note="Remote approval must record the exact host.",
        )

    mislabelled_local = ProviderDescriptor(
        provider_id="ollama",
        kind=ProviderServiceKind.LOCAL_OLLAMA,
        endpoint_url="https://gpu.research.example:11434",
    )
    assert evaluate_provider_access(mislabelled_local).allowed is False
    assert evaluate_provider_access(mislabelled_local, [matching]).allowed is True


def test_free_api_requires_specific_approval_and_paid_services_are_always_rejected():
    free = ProviderDescriptor(
        provider_id="free-provider-a",
        kind=ProviderServiceKind.FREE_API_PROVIDER,
        endpoint_url="https://api.free-provider.example/v1",
    )
    denied = evaluate_provider_access(free)
    assert denied.allowed is False
    assert denied.requires_approval is True
    with pytest.raises(PermissionError):
        assert_provider_allowed(free)

    approval = ProviderApprovalRecord(
        approval_id="approval-free-a",
        provider_id="free-provider-a",
        scope="free_api_provider",
        endpoint_host="api.free-provider.example",
        approval_note="Specific recorded approval for free provider A.",
    )
    allowed = evaluate_provider_access(free, [approval])
    assert allowed.allowed is True
    assert allowed.approval_id == "approval-free-a"

    other_provider_approval = ProviderApprovalRecord(
        approval_id="approval-free-b",
        provider_id="free-provider-b",
        scope="free_api_provider",
        endpoint_host="api.free-provider.example",
        approval_note="Approval for free provider B must not authorize provider A.",
    )
    assert evaluate_provider_access(free, [other_provider_approval]).allowed is False
    wrong_host = ProviderApprovalRecord(
        approval_id="approval-free-wrong-host",
        provider_id="free-provider-a",
        scope="free_api_provider",
        endpoint_host="other.free-provider.example",
        approval_note="Approval host mismatch must not authorize provider A.",
    )
    assert evaluate_provider_access(free, [wrong_host]).allowed is False

    paid = ProviderDescriptor(
        provider_id="paid-provider",
        kind=ProviderServiceKind.PAID_SERVICE,
        endpoint_url="https://api.paid-provider.example/v1",
    )
    free_style_approval = ProviderApprovalRecord(
        approval_id="approval-paid-attempt",
        provider_id="paid-provider",
        scope="free_api_provider",
        endpoint_host="api.paid-provider.example",
        approval_note="Paid services must be rejected even with an approval record.",
    )
    for approvals in ((), (free_style_approval,)):
        decision = evaluate_provider_access(paid, approvals)
        assert decision.allowed is False
        assert decision.requires_approval is False
        assert "Paid services" in decision.message
        with pytest.raises(PermissionError):
            assert_provider_allowed(paid, approvals)


def test_backend_settings_derive_provider_approval_only_from_recorded_env_flag():
    local_settings = load_settings({})
    local_decision = local_settings.ollama_access_decision()
    assert local_decision.allowed is True
    assert local_decision.service_kind is ProviderServiceKind.LOCAL_OLLAMA
    assert local_decision.requires_approval is False
    assert local_settings.provider_approvals() == ()

    remote_settings = load_settings(
        {
            "FAULTLINE_OLLAMA_BASE_URL": "https://gpu.research.example:11434",
            "FAULTLINE_REMOTE_OLLAMA_APPROVED": "true",
        }
    )
    remote_decision = remote_settings.ollama_access_decision()
    assert remote_decision.allowed is True
    assert remote_decision.service_kind is ProviderServiceKind.REMOTE_OLLAMA
    assert remote_decision.requires_approval is True
    assert remote_decision.approval_id == "env:FAULTLINE_REMOTE_OLLAMA_APPROVED"

    with pytest.raises(ValueError):
        load_settings({"FAULTLINE_OLLAMA_BASE_URL": "https://gpu.research.example:11434"})
