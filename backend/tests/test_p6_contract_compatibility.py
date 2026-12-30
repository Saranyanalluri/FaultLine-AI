"""Regression test proving P6 execution contract sourceHashes stay byte-identical to checkpoint."""

from __future__ import annotations

import hashlib
import subprocess
from pathlib import Path

from faultline_backend.adaptive_run import _execution_contract

CHECKPOINT = "8d044b7672d6cc7ee5e72093c70835a05fd8500e"
REPO_ROOT = Path(__file__).resolve().parents[2]
PKG_DIR = REPO_ROOT / "backend" / "src" / "faultline_backend"


def _git_ls_root_py() -> list[str]:
    out = subprocess.check_output(
        ["git", "ls-tree", "--name-only", f"{CHECKPOINT}:backend/src/faultline_backend"],
        cwd=REPO_ROOT,
        text=True,
    )
    return sorted(line.strip() for line in out.splitlines() if line.strip().endswith(".py"))


def _git_blob_sha256(name: str) -> str:
    data = subprocess.check_output(
        ["git", "show", f"{CHECKPOINT}:backend/src/faultline_backend/{name}"],
        cwd=REPO_ROOT,
    )
    return hashlib.sha256(data).hexdigest()


def _file_lf_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def test_p6_root_source_hashes_match_checkpoint_byte_for_byte() -> None:
    expected_files = _git_ls_root_py()
    actual_contract = _execution_contract()
    actual_hashes = actual_contract["sourceHashes"]

    assert sorted(actual_hashes) == expected_files, (
        "Top-level backend/src/faultline_backend/*.py list must match P6 checkpoint 8d044b7."
    )
    for filename in expected_files:
        expected_sha = _git_blob_sha256(filename)
        # Normalize CRLF -> LF on Windows checkouts with core.autocrlf=true while still
        # verifying every non-line-ending byte matches checkpoint 8d044b7.
        actual_lf_sha = _file_lf_sha256(PKG_DIR / filename)
        assert actual_lf_sha == expected_sha, (
            f"P6 contract file {filename} differs from checkpoint {CHECKPOINT}."
        )
