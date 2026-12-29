"""CLI launcher for the full-contract P1–P10 FastAPI service."""

from __future__ import annotations

import argparse
import os

import uvicorn

from ..adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings
from ..config import load_settings
from ..ollama_adapter import OllamaModelInfo, OllamaProviderAdapter
from .mock_provider import build_deterministic_mock_transport
from .mock_seed import seed_mock_e2e_workspace
from .service import create_app
from .store import FaultLineStore


def main() -> None:
    parser = argparse.ArgumentParser(description="FaultLine AI local FastAPI backend (P1–P10)")
    parser.add_argument(
        "--db-path",
        default=os.environ.get("FAULTLINE_DB_PATH", ":memory:"),
        help="Path to local SQLite persistence file (default: in-memory).",
    )
    parser.add_argument(
        "--mock-e2e",
        action="store_true",
        help=(
            "Explicitly attach the deterministic mock inference provider and seed "
            "Z3-verified illustrative E2E records labeled DEMO_FIXTURE."
        ),
    )
    args = parser.parse_args()

    settings = load_settings()
    store = FaultLineStore(args.db_path, secret_values=settings.secret_values())

    if args.mock_e2e:
        mock_transport = build_deterministic_mock_transport()
        adapter = OllamaProviderAdapter(
            inference_settings=default_frozen_inference_settings(),
            transport=mock_transport,
        )
        model = OllamaModelInfo(model_id=FROZEN_MODEL_ID, digest=FROZEN_MODEL_DIGEST)
        seed_mock_e2e_workspace(store, transport=mock_transport)
        app = create_app(
            settings,
            store=store,
            inference_adapter=adapter,
            inference_model=model,
            mock_transport=mock_transport,
            is_mock_inference=True,
        )
    else:
        app = create_app(settings, store=store)

    uvicorn.run(app, host=settings.host, port=settings.port)


if __name__ == "__main__":
    main()
