"""Tests for server-side configuration, secret handling, and redaction."""

from __future__ import annotations

import json
import tempfile
from pathlib import Path

import pytest
from pydantic import ValidationError

from faultline_backend import (
    BASIC_SCHOLARSHIP_REFERENCE_CASES,
    DEFAULT_CORS_ORIGINS,
    SCHOLARSHIP_BASIC_TEMPLATE,
    BackendSettings,
    load_settings,
    serialize_applicant_case_export,
    serialize_policy_export,
)
from faultline_backend.redaction import (
    REDACTED,
    dumps_sanitized_json,
    is_sensitive_key,
    redact_text,
    sanitize_payload,
)
from _helpers import clone_case, clone_policy

SECRET = "sk-test-super-secret-1234567890"
EXPORTED_AT = "2026-12-24T00:00:00.000Z"


def test_default_settings_are_local_and_sequential() -> None:
    settings = load_settings({})
    assert settings.host == "127.0.0.1"
    assert settings.port == 8000
    assert settings.bind_scope == "loopback"
    assert settings.inference_mode == "local_sequential"
    assert settings.inference_max_concurrency == 1
    assert settings.solver_timeout_ms == 5000
    assert settings.ollama_is_local is True
    assert settings.remote_ollama_approved is False
    assert settings.cors_origins == DEFAULT_CORS_ORIGINS
    assert settings.secrets_configured() == ()
    assert settings.secret_values() == ()
    public = settings.public_config()
    assert public["bindScope"] == "loopback"
    assert public["inferenceMode"] == "local_sequential"
    assert public["maxConcurrency"] == 1
    assert public["solverTimeoutMs"] == 5000
    assert public["secretsConfigured"] == []


def test_environment_settings_load_and_validate() -> None:
    settings = load_settings(
        {
            "FAULTLINE_HOST": "localhost",
            "FAULTLINE_PORT": "8123",
            "FAULTLINE_CORS_ORIGINS": (
                "http://localhost:3000, https://app.example:8443/"
            ),
            "FAULTLINE_INFERENCE_MODE": "local_sequential",
            "FAULTLINE_MAX_CONCURRENCY": "1",
            "FAULTLINE_SOLVER_TIMEOUT_MS": "2500",
            "FAULTLINE_OLLAMA_BASE_URL": "http://127.0.0.1:11434/",
        }
    )
    assert settings.host == "localhost"
    assert settings.port == 8123
    assert settings.cors_origins == (
        "http://localhost:3000",
        "https://app.example:8443",
    )
    assert settings.inference_max_concurrency == 1
    assert settings.solver_timeout_ms == 2500
    assert settings.ollama_base_url == "http://127.0.0.1:11434"


def test_secrets_come_from_server_environment_and_are_masked() -> None:
    env = {
        "FAULTLINE_OPENAI_API_KEY": SECRET,
        "FAULTLINE_GEMINI_API_KEY": "AIza-gemini-secret-value",
        "FAULTLINE_CUSTOM_PROVIDER_KEY": "custom-provider-secret",
        "FAULTLINE_OLLAMA_API_KEY": "ollama-secret-value",
    }
    settings = load_settings(env)
    assert settings.secrets_configured() == (
        "openai",
        "gemini",
        "custom_adapter",
        "ollama",
    )
    assert set(settings.secret_values()) == {
        SECRET,
        "AIza-gemini-secret-value",
        "custom-provider-secret",
        "ollama-secret-value",
    }
    # Public config lists provider names only.
    public = settings.public_config()
    assert public["secretsConfigured"] == [
        "openai",
        "gemini",
        "custom_adapter",
        "ollama",
    ]
    public_text = json.dumps(public)
    for secret in settings.secret_values():
        assert secret not in public_text

    # Pydantic SecretStr hides values in all common serializations.
    for text in (
        repr(settings),
        str(settings),
        settings.model_dump_json(),
        json.dumps(settings.model_dump(mode="json")),
    ):
        for secret in settings.secret_values():
            assert secret not in text


def test_settings_do_not_read_dotenv_files(monkeypatch) -> None:
    original_cwd = Path.cwd()
    with tempfile.TemporaryDirectory(prefix="faultline_dotenv_") as temp_dir:
        (Path(temp_dir) / ".env").write_text(
            f"FAULTLINE_OPENAI_API_KEY={SECRET}\nFAULTLINE_PORT=9999\n",
            encoding="utf-8",
        )
        try:
            monkeypatch.chdir(temp_dir)
            settings = load_settings({})
            assert settings.openai_api_key is None
            assert settings.secret_values() == ()
            assert settings.port == 8000

            settings_with_env = load_settings({"FAULTLINE_OPENAI_API_KEY": SECRET})
            assert settings_with_env.secret_values() == (SECRET,)
        finally:
            monkeypatch.chdir(original_cwd)


def test_empty_secret_environment_values_are_treated_as_unset() -> None:
    settings = load_settings(
        {
            "FAULTLINE_OPENAI_API_KEY": "   ",
            "FAULTLINE_GEMINI_API_KEY": "",
        }
    )
    assert settings.openai_api_key is None
    assert settings.gemini_api_key is None
    assert settings.secrets_configured() == ()


def test_remote_binding_requires_explicit_approval() -> None:
    with pytest.raises(ValidationError):
        BackendSettings(host="0.0.0.0")
    with pytest.raises(ValidationError):
        load_settings({"FAULTLINE_HOST": "0.0.0.0"})

    approved = load_settings(
        {
            "FAULTLINE_HOST": "0.0.0.0",
            "FAULTLINE_ALLOW_REMOTE_BIND": "true",
        }
    )
    assert approved.bind_scope == "remote_approved"
    assert approved.host == "0.0.0.0"

    with pytest.raises(ValueError):
        load_settings({"FAULTLINE_ALLOW_REMOTE_BIND": "maybe"})


def test_remote_ollama_endpoint_requires_explicit_approval() -> None:
    with pytest.raises(ValidationError):
        load_settings({"FAULTLINE_OLLAMA_BASE_URL": "http://192.168.1.50:11434"})

    approved = load_settings(
        {
            "FAULTLINE_OLLAMA_BASE_URL": "https://ollama.example:11434",
            "FAULTLINE_REMOTE_OLLAMA_APPROVED": "true",
        }
    )
    assert approved.ollama_is_local is False
    assert approved.remote_ollama_approved is True

    with pytest.raises(ValidationError):
        load_settings(
            {"FAULTLINE_OLLAMA_BASE_URL": "ftp://127.0.0.1:11434"}
        )
    with pytest.raises(ValueError):
        load_settings({"FAULTLINE_REMOTE_OLLAMA_APPROVED": "sometimes"})


def test_sequential_local_inference_is_the_only_supported_mode() -> None:
    for value in ("2", "4"):
        with pytest.raises(ValidationError):
            load_settings({"FAULTLINE_MAX_CONCURRENCY": value})
    with pytest.raises(ValidationError):
        load_settings({"FAULTLINE_INFERENCE_MODE": "parallel_remote"})
    with pytest.raises(ValueError):
        load_settings({"FAULTLINE_MAX_CONCURRENCY": "many"})
    with pytest.raises(ValidationError):
        load_settings({"FAULTLINE_PORT": "70000"})
    with pytest.raises(ValidationError):
        load_settings({"FAULTLINE_PORT": "not-a-port"})
    for timeout in ("0", "60001"):
        with pytest.raises(ValidationError):
            load_settings({"FAULTLINE_SOLVER_TIMEOUT_MS": timeout})
    with pytest.raises(ValueError):
        load_settings({"FAULTLINE_SOLVER_TIMEOUT_MS": "not-a-number"})


@pytest.mark.parametrize(
    "origins",
    [
        "*",
        "http://localhost:3000, *",
        "ftp://localhost:3000",
        "http://localhost:3000/path",
        "http://localhost:3000?x=1",
        ",,,",
    ],
)
def test_invalid_cors_origins_are_rejected(origins: str) -> None:
    with pytest.raises((ValueError, ValidationError)):
        load_settings({"FAULTLINE_CORS_ORIGINS": origins})


def test_redaction_strips_credentials_keys_and_secret_values() -> None:
    payload = {
        "apiKey": SECRET,
        "api_key": SECRET,
        "Authorization": "Bearer abc",
        "nested": {
            "token": "tok-123",
            "password": "pw",
            "client_secret": "cs",
            "privateKey": "pk",
            "safe": f"value {SECRET} end",
            "missing": None,
            "items": [{"credential": "c"}, SECRET, 5],
        },
        "sourceLabel": "Synthetic fixture",
        "bool": False,
    }
    original_text = json.dumps(payload)
    clean = sanitize_payload(payload, [SECRET])

    assert json.dumps(payload) == original_text  # input is not mutated
    for key in ("apiKey", "api_key", "Authorization", "token", "password", "client_secret", "privateKey", "credential"):
        assert key not in json.dumps(clean)
    assert clean["nested"]["safe"] == f"value {REDACTED} end"
    assert clean["nested"]["missing"] is None
    assert clean["nested"]["items"] == [{}, REDACTED, 5]
    assert clean["sourceLabel"] == "Synthetic fixture"
    assert clean["bool"] is False
    assert SECRET not in json.dumps(clean)


def test_redaction_helpers_cover_text_and_sensitive_key_detection() -> None:
    assert is_sensitive_key("x-api-key") is True
    assert is_sensitive_key("sourceLabel") is False
    assert is_sensitive_key("expected") is False
    assert redact_text(f"a {SECRET} b", [SECRET]) == f"a {REDACTED} b"
    dumped = dumps_sanitized_json({"note": SECRET, "secret": SECRET}, [SECRET])
    assert SECRET not in dumped
    assert json.loads(dumped) == {"note": REDACTED}


def test_policy_and_applicant_exports_scrub_secret_values() -> None:
    policy = clone_policy(SCHOLARSHIP_BASIC_TEMPLATE)
    policy.research_notes = f"Synthetic note with accidental credential {SECRET}."
    policy_export = serialize_policy_export(
        policy, EXPORTED_AT, secret_values=[SECRET]
    )
    assert SECRET not in policy_export
    assert REDACTED in policy_export
    parsed_policy = json.loads(policy_export)
    assert parsed_policy["policy"]["researchNotes"].startswith("Synthetic note")
    assert SECRET not in json.dumps(parsed_policy)

    applicant_case = clone_case(BASIC_SCHOLARSHIP_REFERENCE_CASES[0])
    applicant_case.description = f"Unexpected {SECRET} in description."
    case_export = serialize_applicant_case_export(
        applicant_case, EXPORTED_AT, secret_values=[SECRET]
    )
    assert SECRET not in case_export
    assert REDACTED in case_export
    assert json.loads(case_export)["applicantCase"]["caseId"] == applicant_case.case_id
