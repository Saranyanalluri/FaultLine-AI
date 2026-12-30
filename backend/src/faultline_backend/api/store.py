"""Thread-safe local SQLite persistence for FaultLine AI experiments and evidence (P10).

Stores credential-sanitized JSON snapshots only. Missing explicit IDs raise
``StoreNotFoundError`` instead of substituting another record.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from ..redaction import sanitize_payload

LIFECYCLE_TRANSITIONS: dict[str, frozenset[str]] = {
    "DRAFT": frozenset({"QUEUED", "CANCELLED"}),
    "QUEUED": frozenset({"RUNNING", "CANCEL_REQUESTED", "CANCELLED", "FAILED"}),
    "RUNNING": frozenset({"PAUSE_REQUESTED", "PAUSED", "CANCEL_REQUESTED", "CANCELLED", "COMPLETED", "FAILED"}),
    "PAUSE_REQUESTED": frozenset({"PAUSED", "CANCEL_REQUESTED", "CANCELLED", "FAILED"}),
    "PAUSED": frozenset({"RUNNING", "CANCEL_REQUESTED", "CANCELLED", "FAILED"}),
    "CANCEL_REQUESTED": frozenset({"CANCELLED", "FAILED"}),
    "CANCELLED": frozenset(),
    "COMPLETED": frozenset(),
    "FAILED": frozenset(),
}


class StoreNotFoundError(LookupError):
    """Raised when an explicit identifier is absent from persistence."""


class InvalidLifecycleTransitionError(ValueError):
    """Raised when a requested experiment lifecycle transition is invalid."""


def _dumps(payload: Any, secret_values: Iterable[str] = ()) -> str:
    clean = sanitize_payload(payload, secret_values)
    return json.dumps(clean, ensure_ascii=False, allow_nan=False, sort_keys=True)


def _loads(raw: str | None) -> Any:
    if raw is None:
        return None
    return json.loads(raw)


class FaultLineStore:
    """Local SQLite-backed store with safe locking and credential redaction."""

    def __init__(
        self,
        db_path: str | Path = ":memory:",
        *,
        secret_values: Iterable[str] = (),
    ) -> None:
        self._secret_values = tuple(s for s in secret_values if s)
        self._lock = threading.RLock()
        self._db_path = str(db_path)
        if self._db_path != ":memory:":
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self._db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS experiments (
                    experiment_id TEXT PRIMARY KEY,
                    lifecycle_state TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    config_snapshot_json TEXT,
                    monitor_json TEXT NOT NULL,
                    registry_json TEXT NOT NULL,
                    summary_json TEXT,
                    created_at_iso TEXT NOT NULL,
                    updated_at_iso TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS experiment_events (
                    experiment_id TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    event_id TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    PRIMARY KEY (experiment_id, seq)
                );

                CREATE TABLE IF NOT EXISTS experiment_cases (
                    experiment_id TEXT NOT NULL,
                    case_id TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    PRIMARY KEY (experiment_id, case_id)
                );

                CREATE TABLE IF NOT EXISTS failures (
                    case_id TEXT PRIMARY KEY,
                    experiment_id TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    verification_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS failure_sources (
                    case_id TEXT PRIMARY KEY,
                    experiment_id TEXT NOT NULL,
                    policy_json TEXT NOT NULL,
                    record_json TEXT NOT NULL,
                    distractors_json TEXT NOT NULL,
                    raw_evidence_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS adaptive_comparisons (
                    comparison_id TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL,
                    decisions_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS minimizer_runs (
                    minimization_id TEXT PRIMARY KEY,
                    case_id TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS correction_runs (
                    run_id TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS transfer_runs (
                    transfer_run_id TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS fairness_audits (
                    audit_id TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL
                );
                """
            )
            self._conn.commit()

    # ------------------------------------------------------------------
    # Experiments & Lifecycle
    # ------------------------------------------------------------------

    def save_experiment(
        self,
        *,
        experiment_id: str,
        lifecycle_state: str,
        metadata: dict[str, Any],
        config_snapshot: dict[str, Any] | None,
        monitor: dict[str, Any],
        registry: dict[str, Any],
        summary: dict[str, Any] | None,
        created_at_iso: str,
        updated_at_iso: str,
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO experiments (
                    experiment_id, lifecycle_state, metadata_json, config_snapshot_json,
                    monitor_json, registry_json, summary_json, created_at_iso, updated_at_iso
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(experiment_id) DO UPDATE SET
                    lifecycle_state=excluded.lifecycle_state,
                    metadata_json=excluded.metadata_json,
                    config_snapshot_json=excluded.config_snapshot_json,
                    monitor_json=excluded.monitor_json,
                    registry_json=excluded.registry_json,
                    summary_json=excluded.summary_json,
                    updated_at_iso=excluded.updated_at_iso
                """,
                (
                    experiment_id,
                    lifecycle_state,
                    _dumps(metadata, self._secret_values),
                    _dumps(config_snapshot, self._secret_values)
                    if config_snapshot is not None
                    else None,
                    _dumps(monitor, self._secret_values),
                    _dumps(registry, self._secret_values),
                    _dumps(summary, self._secret_values) if summary is not None else None,
                    created_at_iso,
                    updated_at_iso,
                ),
            )
            self._conn.commit()

    def _get_experiment_row(self, experiment_id: str) -> sqlite3.Row:
        row = self._conn.execute(
            "SELECT * FROM experiments WHERE experiment_id = ?", (experiment_id,)
        ).fetchone()
        if row is None:
            raise StoreNotFoundError(f'Experiment "{experiment_id}" was not found.')
        return row

    def list_experiment_metadata(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT metadata_json FROM experiments ORDER BY updated_at_iso DESC"
            ).fetchall()
            return [_loads(row["metadata_json"]) for row in rows]

    def get_experiment_monitor(self, experiment_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._get_experiment_row(experiment_id)
            return _loads(row["monitor_json"])

    def get_experiment_summary(self, experiment_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._get_experiment_row(experiment_id)
            return _loads(row["summary_json"])

    def get_experiment_state(self, experiment_id: str) -> str:
        with self._lock:
            row = self._get_experiment_row(experiment_id)
            return str(row["lifecycle_state"])

    def update_experiment_progress(
        self,
        experiment_id: str,
        *,
        monitor: dict[str, Any],
        summary: dict[str, Any] | None = None,
        updated_at_iso: str,
    ) -> None:
        with self._lock:
            self._get_experiment_row(experiment_id)
            if summary is not None:
                self._conn.execute(
                    """
                    UPDATE experiments
                    SET monitor_json = ?, summary_json = ?, updated_at_iso = ?
                    WHERE experiment_id = ?
                    """,
                    (
                        _dumps(monitor, self._secret_values),
                        _dumps(summary, self._secret_values),
                        updated_at_iso,
                        experiment_id,
                    ),
                )
            else:
                self._conn.execute(
                    """
                    UPDATE experiments
                    SET monitor_json = ?, updated_at_iso = ?
                    WHERE experiment_id = ?
                    """,
                    (
                        _dumps(monitor, self._secret_values),
                        updated_at_iso,
                        experiment_id,
                    ),
                )
            self._conn.commit()

    def transition_experiment(
        self,
        experiment_id: str,
        target_state: str,
        *,
        updated_at_iso: str,
        started_at_iso: str | None = None,
        ended_at_iso: str | None = None,
    ) -> str:
        with self._lock:
            row = self._get_experiment_row(experiment_id)
            current = str(row["lifecycle_state"])
            allowed = LIFECYCLE_TRANSITIONS.get(current, frozenset())
            if target_state not in allowed:
                raise InvalidLifecycleTransitionError(
                    f'Cannot transition experiment "{experiment_id}" from {current} to {target_state}.'
                )
            monitor = _loads(row["monitor_json"])
            monitor["lifecycleState"] = target_state
            if started_at_iso is not None and monitor.get("startedAtIso") is None:
                monitor["startedAtIso"] = started_at_iso
            if ended_at_iso is not None:
                monitor["endedAtIso"] = ended_at_iso
            registry = _loads(row["registry_json"])
            status_map = {
                "COMPLETED": "completed",
                "FAILED": "failed",
                "CANCELLED": "failed",
                "RUNNING": "running",
                "PAUSED": "pending",
                "PAUSE_REQUESTED": "running",
                "CANCEL_REQUESTED": "running",
                "QUEUED": "pending",
            }
            registry["status"] = status_map.get(target_state, registry.get("status", "pending"))
            if "reproducibility" in registry and isinstance(registry["reproducibility"], dict):
                registry["reproducibility"]["updatedAtIso"] = updated_at_iso
            metadata = _loads(row["metadata_json"])
            if target_state == "COMPLETED":
                metadata["status"] = "completed"
            elif target_state in {"FAILED", "CANCELLED"}:
                metadata["status"] = "failed"
            else:
                metadata["status"] = "pending"
            self._conn.execute(
                """
                UPDATE experiments
                SET lifecycle_state = ?, monitor_json = ?, registry_json = ?,
                    metadata_json = ?, updated_at_iso = ?
                WHERE experiment_id = ?
                """,
                (
                    target_state,
                    _dumps(monitor, self._secret_values),
                    _dumps(registry, self._secret_values),
                    _dumps(metadata, self._secret_values),
                    updated_at_iso,
                    experiment_id,
                ),
            )
            self._conn.commit()
            return target_state

    def append_experiment_event(self, experiment_id: str, event: dict[str, Any]) -> None:
        with self._lock:
            row = self._conn.execute(
                "SELECT COALESCE(MAX(seq), 0) AS max_seq FROM experiment_events WHERE experiment_id = ?",
                (experiment_id,),
            ).fetchone()
            next_seq = int(row["max_seq"]) + 1
            self._conn.execute(
                "INSERT INTO experiment_events (experiment_id, seq, event_id, payload_json) VALUES (?, ?, ?, ?)",
                (experiment_id, next_seq, str(event["eventId"]), _dumps(event, self._secret_values)),
            )
            self._conn.commit()

    def get_experiment_events(self, experiment_id: str) -> list[dict[str, Any]]:
        with self._lock:
            self._get_experiment_row(experiment_id)
            rows = self._conn.execute(
                "SELECT payload_json FROM experiment_events WHERE experiment_id = ? ORDER BY seq ASC",
                (experiment_id,),
            ).fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def save_experiment_case(self, experiment_id: str, case_record: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO experiment_cases (experiment_id, case_id, payload_json)
                VALUES (?, ?, ?)
                ON CONFLICT(experiment_id, case_id) DO UPDATE SET payload_json=excluded.payload_json
                """,
                (experiment_id, str(case_record["caseId"]), _dumps(case_record, self._secret_values)),
            )
            self._conn.commit()

    def get_experiment_cases(self, experiment_id: str) -> list[dict[str, Any]]:
        with self._lock:
            self._get_experiment_row(experiment_id)
            rows = self._conn.execute(
                "SELECT payload_json FROM experiment_cases WHERE experiment_id = ? ORDER BY case_id ASC",
                (experiment_id,),
            ).fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def list_registry_experiments(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT registry_json FROM experiments ORDER BY updated_at_iso DESC"
            ).fetchall()
            return [_loads(row["registry_json"]) for row in rows]

    def get_registry_experiment(self, experiment_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._get_experiment_row(experiment_id)
            return _loads(row["registry_json"])

    # ------------------------------------------------------------------
    # Failures, Proofs, & Reproducible Failure Sources
    # ------------------------------------------------------------------

    def save_failure(self, evidence: dict[str, Any], verification: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO failures (case_id, experiment_id, payload_json, verification_json)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(case_id) DO UPDATE SET
                    experiment_id=excluded.experiment_id,
                    payload_json=excluded.payload_json,
                    verification_json=excluded.verification_json
                """,
                (
                    str(evidence["caseId"]),
                    str(evidence["experimentId"]),
                    _dumps(evidence, self._secret_values),
                    _dumps(verification, self._secret_values),
                ),
            )
            self._conn.commit()

    def save_failure_source(
        self,
        *,
        case_id: str,
        experiment_id: str,
        policy: dict[str, Any],
        record: dict[str, Any],
        distractors: list[dict[str, Any]],
        raw_evidence: dict[str, Any],
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO failure_sources (
                    case_id, experiment_id, policy_json, record_json,
                    distractors_json, raw_evidence_json
                ) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(case_id) DO UPDATE SET
                    experiment_id=excluded.experiment_id,
                    policy_json=excluded.policy_json,
                    record_json=excluded.record_json,
                    distractors_json=excluded.distractors_json,
                    raw_evidence_json=excluded.raw_evidence_json
                """,
                (
                    case_id,
                    experiment_id,
                    _dumps(policy, self._secret_values),
                    _dumps(record, self._secret_values),
                    _dumps(distractors, self._secret_values),
                    _dumps(raw_evidence, self._secret_values),
                ),
            )
            self._conn.commit()

    def get_failure_source(self, case_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM failure_sources WHERE case_id = ?", (case_id,)
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(
                    f'Verified discovery failure source "{case_id}" was not found.'
                )
            return {
                "caseId": str(row["case_id"]),
                "experimentId": str(row["experiment_id"]),
                "policy": _loads(row["policy_json"]),
                "record": _loads(row["record_json"]),
                "distractors": _loads(row["distractors_json"]),
                "rawEvidence": _loads(row["raw_evidence_json"]),
            }

    def list_failures(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT payload_json FROM failures ORDER BY case_id ASC").fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def get_failure(self, case_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                "SELECT payload_json FROM failures WHERE case_id = ?", (case_id,)
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Failure case "{case_id}" was not found.')
            return _loads(row["payload_json"])

    def get_verification(self, case_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                "SELECT verification_json FROM failures WHERE case_id = ?", (case_id,)
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Verification evidence for case "{case_id}" was not found.')
            return _loads(row["verification_json"])

    # ------------------------------------------------------------------
    # Adaptive Arena
    # ------------------------------------------------------------------

    def save_adaptive_comparison(
        self, comparison: dict[str, Any], decisions: list[dict[str, Any]]
    ) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO adaptive_comparisons (comparison_id, payload_json, decisions_json)
                VALUES (?, ?, ?)
                ON CONFLICT(comparison_id) DO UPDATE SET
                    payload_json=excluded.payload_json,
                    decisions_json=excluded.decisions_json
                """,
                (
                    str(comparison["comparisonId"]),
                    _dumps(comparison, self._secret_values),
                    _dumps(decisions, self._secret_values),
                ),
            )
            self._conn.commit()

    def list_adaptive_comparisons(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT payload_json FROM adaptive_comparisons ORDER BY comparison_id ASC"
            ).fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def get_adaptive_comparison(self, comparison_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                "SELECT payload_json FROM adaptive_comparisons WHERE comparison_id = ?",
                (comparison_id,),
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Adaptive comparison "{comparison_id}" was not found.')
            return _loads(row["payload_json"])

    def get_adaptive_decisions(self, comparison_id: str) -> list[dict[str, Any]]:
        with self._lock:
            row = self._conn.execute(
                "SELECT decisions_json FROM adaptive_comparisons WHERE comparison_id = ?",
                (comparison_id,),
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Adaptive comparison "{comparison_id}" was not found.')
            return _loads(row["decisions_json"])

    # ------------------------------------------------------------------
    # Minimizer (preserves distinct runs per minimization_id)
    # ------------------------------------------------------------------

    def save_minimizer_run(self, record: dict[str, Any]) -> None:
        with self._lock:
            row = self._conn.execute(
                "SELECT COALESCE(MAX(seq), 0) AS max_seq FROM minimizer_runs"
            ).fetchone()
            next_seq = int(row["max_seq"]) + 1
            self._conn.execute(
                """
                INSERT INTO minimizer_runs (minimization_id, case_id, seq, payload_json)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(minimization_id) DO UPDATE SET
                    case_id=excluded.case_id,
                    seq=excluded.seq,
                    payload_json=excluded.payload_json
                """,
                (
                    str(record["minimizationId"]),
                    str(record["sourceCaseId"]),
                    next_seq,
                    _dumps(record, self._secret_values),
                ),
            )
            self._conn.commit()

    def list_minimizer_runs(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT payload_json FROM minimizer_runs ORDER BY seq DESC"
            ).fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def get_minimizer_run(self, identifier: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT payload_json FROM minimizer_runs
                WHERE minimization_id = ? OR case_id = ?
                ORDER BY seq DESC
                LIMIT 1
                """,
                (identifier, identifier),
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Minimization run "{identifier}" was not found.')
            return _loads(row["payload_json"])

    # ------------------------------------------------------------------
    # Correction & Transfer
    # ------------------------------------------------------------------

    def save_correction_run(self, record: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO correction_runs (run_id, payload_json) VALUES (?, ?)
                ON CONFLICT(run_id) DO UPDATE SET payload_json=excluded.payload_json
                """,
                (str(record["runId"]), _dumps(record, self._secret_values)),
            )
            self._conn.commit()

    def list_correction_runs(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT payload_json FROM correction_runs ORDER BY run_id ASC"
            ).fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def get_correction_run(self, run_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                "SELECT payload_json FROM correction_runs WHERE run_id = ?", (run_id,)
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Correction run "{run_id}" was not found.')
            return _loads(row["payload_json"])

    def save_transfer_run(self, record: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO transfer_runs (transfer_run_id, payload_json) VALUES (?, ?)
                ON CONFLICT(transfer_run_id) DO UPDATE SET payload_json=excluded.payload_json
                """,
                (str(record["transferRunId"]), _dumps(record, self._secret_values)),
            )
            self._conn.commit()

    def list_transfer_runs(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT payload_json FROM transfer_runs ORDER BY transfer_run_id ASC"
            ).fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def get_transfer_run(self, transfer_run_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                "SELECT payload_json FROM transfer_runs WHERE transfer_run_id = ?",
                (transfer_run_id,),
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Transfer run "{transfer_run_id}" was not found.')
            return _loads(row["payload_json"])

    # ------------------------------------------------------------------
    # Fairness
    # ------------------------------------------------------------------

    def save_fairness_audit(self, record: dict[str, Any]) -> None:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO fairness_audits (audit_id, payload_json) VALUES (?, ?)
                ON CONFLICT(audit_id) DO UPDATE SET payload_json=excluded.payload_json
                """,
                (str(record["auditId"]), _dumps(record, self._secret_values)),
            )
            self._conn.commit()

    def list_fairness_audits(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT payload_json FROM fairness_audits ORDER BY audit_id ASC"
            ).fetchall()
            return [_loads(row["payload_json"]) for row in rows]

    def get_fairness_audit(self, audit_id: str) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute(
                "SELECT payload_json FROM fairness_audits WHERE audit_id = ?", (audit_id,)
            ).fetchone()
            if row is None:
                raise StoreNotFoundError(f'Fairness audit "{audit_id}" was not found.')
            return _loads(row["payload_json"])


__all__ = [
    "LIFECYCLE_TRANSITIONS",
    "FaultLineStore",
    "InvalidLifecycleTransitionError",
    "StoreNotFoundError",
]
