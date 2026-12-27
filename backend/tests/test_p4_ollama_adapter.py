"""P4 mocked tests for the local Ollama provider adapter."""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest
from pydantic import ValidationError

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    SCHOLARSHIP_BASIC_TEMPLATE,
    BackendSettings,
    DataPartition,
    ModelNotFoundError,
    OllamaCallStatus,
    OllamaDiscoveryError,
    OllamaInferenceSettings,
    OllamaModelInfo,
    OllamaProviderAdapter,
    ProviderApprovalRecord,
    ProviderApprovalScope,
    ProviderContractError,
    SyntheticCaseRecord,
    build_scored_prompt_for_record,
    load_settings,
    parse_ollama_generate_payload,
    parse_ollama_tags_payload,
)
from _helpers import clone_case

MODEL_ID = "llama3.2:3b"
MODEL_DIGEST = "a" * 64
SECRET = "ollama-secret-value-12345"


def _model() -> OllamaModelInfo:
    return OllamaModelInfo(
        model_id=MODEL_ID,
        model_name=MODEL_ID,
        digest=MODEL_DIGEST,
        size_bytes=2019393189,
        parameter_size="3.2B",
        quantization_level="Q4_K_M",
        family="llama",
        context_length=131072,
    )


def _prompt():
    case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    record = SyntheticCaseRecord(
        record_id=f"rec-{case.case_id}",
        partition=DataPartition.DISCOVERY,
        applicant_case=case,
    )
    return build_scored_prompt_for_record(SCHOLARSHIP_BASIC_TEMPLATE, record)


def _adapter(handler, *, clock=None, settings: BackendSettings | None = None):
    kwargs: dict[str, Any] = {
        "inference_settings": OllamaInferenceSettings(
            endpoint_url="http://127.0.0.1:11434",
            request_timeout_seconds=5.0,
            connect_timeout_seconds=1.0,
        ),
        "transport": httpx.MockTransport(handler),
    }
    if settings is not None:
        kwargs["settings"] = settings
    if clock is not None:
        kwargs["clock"] = clock
    return OllamaProviderAdapter(**kwargs)


def _tags_payload() -> dict[str, Any]:
    return {
        "models": [
            {
                "name": MODEL_ID,
                "model": MODEL_ID,
                "modified_at": "2026-12-11T14:25:19.3762382+05:30",
                "size": 2019393189,
                "digest": MODEL_DIGEST,
                "details": {
                    "parent_model": "",
                    "format": "gguf",
                    "family": "llama",
                    "families": ["llama"],
                    "parameter_size": "3.2B",
                    "quantization_level": "Q4_K_M",
                    "context_length": 131072,
                },
            }
        ]
    }


def _generate_payload(verdict: str = "ELIGIBLE", **extra: Any) -> dict[str, Any]:
    response_object = {
        "verdict": verdict,
        "explanation": "Synthetic explanation.",
    }
    payload = {
        "model": MODEL_ID,
        "response": json.dumps(response_object),
        "done": True,
        "total_duration": 123456789,
        "eval_count": 12,
        "prompt_eval_count": 34,
    }
    payload.update(extra)
    return payload


# ---------------------------------------------------------------------------
# Model discovery and exact identification
# ---------------------------------------------------------------------------


def test_discover_models_validates_tags_and_reports_exact_identity() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=_tags_payload())

    adapter = _adapter(handler)
    models = adapter.discover_models()
    assert [item.model_id for item in models] == [MODEL_ID]
    info = models[0]
    assert info.model_name == MODEL_ID
    assert info.digest == MODEL_DIGEST
    assert info.size_bytes == 2019393189
    assert info.parameter_size == "3.2B"
    assert info.quantization_level == "Q4_K_M"
    assert info.family == "llama"
    assert info.context_length == 131072
    assert seen[0].method == "GET"
    assert seen[0].url.path == "/api/tags"
    assert adapter.provider_id == "ollama"
    assert adapter.access_decision.allowed is True


def test_missing_optional_model_measurements_stay_null_not_zero_or_unknown() -> None:
    payload = {
        "models": [
            {
                "name": MODEL_ID,
                # size, digest, modified_at, details are all absent.
            }
        ]
    }
    models = parse_ollama_tags_payload(payload)
    info = models[0]
    assert info.size_bytes is None
    assert info.digest is None
    assert info.modified_at is None
    assert info.parameter_size is None
    assert info.quantization_level is None
    assert info.family is None
    assert info.context_length is None
    serialized = info.model_dump(by_alias=True, exclude_none=True, mode="json")
    assert "sizeBytes" not in serialized
    assert "parameterSize" not in serialized


def test_tags_contract_rejects_malformed_payloads() -> None:
    with pytest.raises(ProviderContractError):
        parse_ollama_tags_payload({"models": "not-a-list"})
    with pytest.raises(ProviderContractError):
        parse_ollama_tags_payload({"models": [{"name": ""}]})
    with pytest.raises(ProviderContractError):
        parse_ollama_tags_payload({"models": [{"name": MODEL_ID, "size": "unknown"}]})
    with pytest.raises(ProviderContractError):
        parse_ollama_tags_payload({"models": [{"name": MODEL_ID, "details": {"parameter_size": 3}}]})


def test_discovery_transport_timeout_and_invalid_body_fail_explicitly() -> None:
    def connect_error(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(OllamaDiscoveryError):
        _adapter(connect_error).discover_models()

    def timeout_error(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("read timeout", request=request)

    with pytest.raises(OllamaDiscoveryError):
        _adapter(timeout_error).discover_models()

    def bad_status(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="unavailable")

    with pytest.raises(OllamaDiscoveryError):
        _adapter(bad_status).discover_models()

    def invalid_json(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="not json")

    with pytest.raises(OllamaDiscoveryError):
        _adapter(invalid_json).discover_models()

    def invalid_contract(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"models": [{"name": ""}]})

    with pytest.raises(OllamaDiscoveryError):
        _adapter(invalid_contract).discover_models()


def test_resolve_exact_model_requires_exact_identifier_without_substitution() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_tags_payload())

    adapter = _adapter(handler)
    resolved = adapter.resolve_exact_model(MODEL_ID)
    assert resolved.model_id == MODEL_ID
    assert resolved.digest == MODEL_DIGEST
    with pytest.raises(ModelNotFoundError):
        adapter.resolve_exact_model("llama3.2:1b")
    with pytest.raises(ValueError):
        adapter.resolve_exact_model("latest")
    duplicate_models = [
        _model(),
        OllamaModelInfo(model_id=MODEL_ID, digest="b" * 64),
    ]
    with pytest.raises(ProviderContractError):
        adapter.resolve_exact_model(MODEL_ID, models=duplicate_models)


# ---------------------------------------------------------------------------
# Generate requests, settings, timeouts, latency, and runtime contracts
# ---------------------------------------------------------------------------


def test_generate_sends_configured_exact_request_and_returns_measurements() -> None:
    seen: list[httpx.Request] = []
    ticks = iter([10.0, 10.25])

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=_generate_payload())

    settings = OllamaInferenceSettings(
        endpoint_url="http://127.0.0.1:11434",
        model_id=MODEL_ID,
        temperature=0.2,
        top_p=0.9,
        seed=7,
        num_ctx=4096,
        keep_alive="5m",
        json_format=True,
    )
    adapter = _adapter(handler, clock=lambda: next(ticks))
    prompt = _prompt()
    result = adapter.generate(prompt, model=_model(), inference_settings=settings)

    assert result.status is OllamaCallStatus.OK
    assert result.model_id == MODEL_ID
    assert result.model_digest == MODEL_DIGEST
    assert result.latency_ms == 250
    assert result.total_duration_ns == 123456789
    assert result.prompt_eval_count == 34
    assert result.eval_count == 12
    assert result.http_status_code == 200
    assert result.raw_response_text == _generate_payload()["response"]
    assert result.raw_provider_response_json is not None
    json.loads(result.raw_response_text or "")

    request = seen[0]
    assert request.method == "POST"
    assert request.url.path == "/api/generate"
    body = json.loads(request.content)
    assert body["model"] == MODEL_ID
    assert body["stream"] is False
    assert body["format"] == "json"
    assert body["system"] == prompt.system_instruction
    assert body["prompt"] == prompt.user_text
    assert body["options"] == {
        "temperature": 0.2,
        "seed": 7,
        "top_p": 0.9,
        "num_ctx": 4096,
    }
    assert body["keep_alive"] == "5m"


def test_generate_missing_token_counts_remain_null() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        payload = _generate_payload()
        del payload["eval_count"]
        del payload["prompt_eval_count"]
        return httpx.Response(200, json=payload)

    adapter = _adapter(handler)
    result = adapter.generate(_prompt(), model=_model())
    assert result.status is OllamaCallStatus.OK
    assert result.eval_count is None
    assert result.prompt_eval_count is None


def test_generate_distinguishes_transport_error_timeout_http_error_and_contract_error() -> None:
    def connect_error(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    result = _adapter(connect_error).generate(_prompt(), model=_model())
    assert result.status is OllamaCallStatus.TRANSPORT_ERROR
    assert result.raw_response_text is None
    assert result.error_message is not None
    assert isinstance(result.latency_ms, int)

    def timeout_error(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("read timeout", request=request)

    timed_out = _adapter(timeout_error).generate(_prompt(), model=_model())
    assert timed_out.status is OllamaCallStatus.TIMEOUT
    assert timed_out.raw_response_text is None
    assert timed_out.http_status_code is None

    def http_error(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="provider failed")

    failed = _adapter(http_error).generate(_prompt(), model=_model())
    assert failed.status is OllamaCallStatus.TRANSPORT_ERROR
    assert failed.http_status_code == 500
    assert failed.raw_provider_response_json == "provider failed"

    def invalid_json(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="not json")

    bad_json = _adapter(invalid_json).generate(_prompt(), model=_model())
    assert bad_json.status is OllamaCallStatus.TRANSPORT_ERROR
    assert bad_json.raw_provider_response_json == "not json"

    def contract_error(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"done": True})

    contract = _adapter(contract_error).generate(_prompt(), model=_model())
    assert contract.status is OllamaCallStatus.TRANSPORT_ERROR
    assert contract.error_message is not None
    assert "contract violation" in contract.error_message


def test_generate_payload_contract_rejects_invalid_measurements() -> None:
    with pytest.raises(ProviderContractError):
        parse_ollama_generate_payload({"done": True})
    with pytest.raises(ProviderContractError):
        parse_ollama_generate_payload({"response": 42})
    with pytest.raises(ProviderContractError):
        parse_ollama_generate_payload({"response": "{}", "eval_count": "unknown"})
    with pytest.raises(ProviderContractError):
        parse_ollama_generate_payload({"response": "{}", "eval_count": True})
    parsed = parse_ollama_generate_payload({"response": "{}"})
    assert parsed["eval_count"] is None
    assert parsed["prompt_eval_count"] is None
    assert parsed["total_duration_ns"] is None


def test_inference_settings_validate_ranges_and_exact_model_id() -> None:
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(request_timeout_seconds=0.1)
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(request_timeout_seconds=601)
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(connect_timeout_seconds=61)
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(temperature=2.5)
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(seed=True)  # type: ignore[arg-type]
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(model_id="latest")
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(endpoint_url="ftp://127.0.0.1:11434")
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(endpoint_url="http://user:pass@127.0.0.1:11434")
    with pytest.raises(ValidationError):
        OllamaInferenceSettings(keep_alive="   ")

    settings = OllamaInferenceSettings(
        model_id=MODEL_ID, request_timeout_seconds=30.0, temperature=0.0, seed=0
    )
    assert settings.model_id == MODEL_ID
    assert settings.request_timeout_seconds == 30.0


def test_generate_rejects_endpoint_and_model_mismatch() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_generate_payload())

    adapter = _adapter(handler)
    wrong_endpoint = OllamaInferenceSettings(endpoint_url="http://127.0.0.1:11435")
    with pytest.raises(ValueError):
        adapter.generate(
            _prompt(), model=_model(), inference_settings=wrong_endpoint
        )
    wrong_model = OllamaInferenceSettings(
        endpoint_url="http://127.0.0.1:11434", model_id="qwen2.5:3b"
    )
    with pytest.raises(ValueError):
        adapter.generate(_prompt(), model=_model(), inference_settings=wrong_model)


# ---------------------------------------------------------------------------
# Provider access and credential redaction
# ---------------------------------------------------------------------------


def test_remote_ollama_requires_recorded_approval_and_paid_services_stay_out() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=_tags_payload())

    remote_url = "http://192.168.1.50:11434"
    settings = OllamaInferenceSettings(endpoint_url=remote_url)
    with pytest.raises(PermissionError):
        OllamaProviderAdapter(inference_settings=settings, transport=httpx.MockTransport(handler))

    approval = ProviderApprovalRecord(
        approval_id="appr-1",
        provider_id="ollama",
        scope=ProviderApprovalScope.REMOTE_OLLAMA_ENDPOINT,
        endpoint_host="192.168.1.50",
        approval_note="Recorded approval for a synthetic remote endpoint test.",
    )
    approved = OllamaProviderAdapter(
        inference_settings=settings,
        approvals=[approval],
        transport=httpx.MockTransport(handler),
    )
    assert approved.access_decision.allowed is True
    assert approved.access_decision.approval_id == "appr-1"


def test_credentials_are_sent_but_redacted_from_raw_text_errors_and_discovery() -> None:
    seen_headers: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.append(dict(request.headers))
        payload = _generate_payload()
        response_object = json.loads(payload["response"])
        response_object["explanation"] = f"Synthetic text accidentally includes {SECRET}."
        payload["response"] = json.dumps(response_object)
        return httpx.Response(200, json=payload)

    settings = load_settings(
        {
            "FAULTLINE_OLLAMA_API_KEY": SECRET,
            "FAULTLINE_OLLAMA_BASE_URL": "http://127.0.0.1:11434",
        }
    )
    adapter = _adapter(handler, settings=settings)
    result = adapter.generate(_prompt(), model=_model())
    assert result.status is OllamaCallStatus.OK
    assert result.redaction_applied is True
    assert SECRET not in (result.raw_response_text or "")
    assert "[REDACTED]" in (result.raw_response_text or "")
    assert SECRET not in (result.raw_provider_response_json or "")
    assert result.raw_provider_response_json is not None
    assert SECRET not in result.raw_provider_response_json
    assert seen_headers[0]["authorization"] == f"Bearer {SECRET}"

    def error_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"failed with {SECRET}", request=request)

    failed = _adapter(error_handler, settings=settings).generate(
        _prompt(), model=_model()
    )
    assert failed.status is OllamaCallStatus.TRANSPORT_ERROR
    assert failed.error_message is not None
    assert SECRET not in failed.error_message
    assert "[REDACTED]" in failed.error_message

    def discovery_error(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"discovery failed with {SECRET}", request=request)

    with pytest.raises(OllamaDiscoveryError) as exc_info:
        _adapter(discovery_error, settings=settings).discover_models()
    assert SECRET not in str(exc_info.value)
    assert "[REDACTED]" in str(exc_info.value)


def test_server_settings_expose_p4_inference_values_without_secrets() -> None:
    settings = load_settings(
        {
            "FAULTLINE_OLLAMA_MODEL_ID": MODEL_ID,
            "FAULTLINE_OLLAMA_REQUEST_TIMEOUT_SECONDS": "45",
            "FAULTLINE_OLLAMA_CONNECT_TIMEOUT_SECONDS": "2.5",
            "FAULTLINE_OLLAMA_TEMPERATURE": "0.1",
            "FAULTLINE_OLLAMA_SEED": "11",
            "FAULTLINE_OLLAMA_NUM_CTX": "4096",
            "FAULTLINE_OLLAMA_KEEP_ALIVE": "10m",
        }
    )
    inference = settings.ollama_inference_settings()
    assert inference.endpoint_url == "http://127.0.0.1:11434"
    assert inference.model_id == MODEL_ID
    assert inference.request_timeout_seconds == 45.0
    assert inference.connect_timeout_seconds == 2.5
    assert inference.temperature == 0.1
    assert inference.seed == 11
    assert inference.num_ctx == 4096
    assert inference.keep_alive == "10m"
    public = settings.public_config()
    assert public["ollamaModelId"] == MODEL_ID
    assert public["ollamaRequestTimeoutSeconds"] == 45.0
    with pytest.raises(ValueError):
        load_settings({"FAULTLINE_OLLAMA_REQUEST_TIMEOUT_SECONDS": "not-a-number"})
    with pytest.raises(ValidationError):
        load_settings({"FAULTLINE_OLLAMA_MODEL_ID": "latest"})
