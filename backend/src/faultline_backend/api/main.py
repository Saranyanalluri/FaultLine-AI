"""CLI launcher for the full-contract P1–P10 FastAPI service."""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import uvicorn

from ..adaptive import FROZEN_MODEL_DIGEST, FROZEN_MODEL_ID, default_frozen_inference_settings
from ..config import load_settings
from ..dispatch import DispatchBlocked, DispatchManifest, InferenceDispatcher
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
    parser.add_argument(
        "--approved-inference", nargs=2, action="append", metavar=("SHA256", "MANIFEST"),
        help="Load a locally approved manifest by exact SHA-256 and path.",
    )
    parser.add_argument("--inference-journal", type=Path, help="Separate disk-backed dispatch ledger.")
    parser.add_argument(
        "--inference-integrity-key", type=Path,
        help="Private file holding the 32 raw bytes used to authenticate dispatch receipts.",
    )
    args = parser.parse_args()
    approval_options = (bool(args.approved_inference), bool(args.inference_journal), bool(args.inference_integrity_key))
    if len(set(approval_options)) != 1 or (args.mock_e2e and args.approved_inference):
        parser.error("Approved inference requires an approved manifest, a journal and a receipt integrity key. "
                     "These options cannot be combined with --mock-e2e.")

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
    elif args.approved_inference:
        try:
            approvals = [(digest, Path(path).read_bytes()) for digest, path in args.approved_inference]
            dispatcher = InferenceDispatcher(
                args.inference_journal, integrity_key=args.inference_integrity_key.read_bytes(),
                approvals=approvals, secret_values=settings.secret_values(),
            )
            manifests = [DispatchManifest.model_validate_json(blob) for _, blob in approvals]
            first = manifests[0]
            if any(
                (manifest.model_id, manifest.model_digest, manifest.inference_settings)
                != (first.model_id, first.model_digest, first.inference_settings)
                for manifest in manifests[1:]
            ):
                raise ValueError("One API instance must use the same approved model and settings for every manifest.")
            adapter = OllamaProviderAdapter(inference_settings=first.inference_settings)
            model = OllamaModelInfo(model_id=first.model_id, digest=first.model_digest)
        except (DispatchBlocked, ValueError, OSError) as exc:
            parser.error(str(exc))
        app = create_app(settings, store=store, inference_adapter=adapter, inference_model=model,
                         inference_dispatcher=dispatcher)
    else:
        app = create_app(settings, store=store)

    uvicorn.run(app, host=settings.host, port=settings.port)


if __name__ == "__main__":
    main()
