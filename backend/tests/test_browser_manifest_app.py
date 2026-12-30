"""Exercise the exact browser fixture on the non-demo manifest path."""

from fastapi.testclient import TestClient

from browser_manifest_app import make_app


def test_approved_correction_and_fairness_replay_exact_wire_prompts(tmp_path):
    with TestClient(make_app(tmp_path / "fixture.sqlite", "http://localhost:4173")) as client:
        fixture = client.get("/__browser_fixture").json()
        for operation, route in [("correction", "/correction/runs"), ("fairness", "/fairness/audits")]:
            approved = fixture[operation]
            assert client.post(route, json=approved["config"]).status_code == 403
            headers = {"X-FaultLine-Manifest-Sha256": approved["digest"]}
            reply = client.post(route, json=approved["config"], headers=headers)
            assert reply.status_code == 200, reply.text
            assert approved["runId"] in {reply.json().get("runId"), reply.json().get("auditId")}
            assert client.post(route, json=approved["config"], headers=headers).status_code == 403
        assert client.get("/__browser_fixture").json()["generationCalls"] == 4
