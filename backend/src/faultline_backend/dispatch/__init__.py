"""Manifest-bound dispatch for the integrated product. Historical replay stays pinned."""

from __future__ import annotations

import hashlib
import hmac
import json
import sqlite3
import threading
from collections.abc import Callable, Iterable, Iterator
from contextlib import closing, contextmanager, nullcontext
from pathlib import Path
from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, model_validator

from ..adaptive_run import MAX_USED_RAM, MIN_AVAILABLE_RAM
from ..ollama_adapter import OllamaCallResult, OllamaCallStatus, OllamaInferenceSettings
from ..pilot import ResourceSampler
from ..redaction import sanitize_payload

_SHA = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Operation = Literal["experiment", "correction", "transfer", "fairness", "guidance"]
_TRANSPORT = (OllamaCallStatus.TIMEOUT, OllamaCallStatus.TRANSPORT_ERROR)
_PROVIDER_LOCK = threading.Lock()
_LEDGER_APPLICATION_ID = 0x464C4149
_LEDGER_VERSION = 1
_EMPTY_RECEIPT_HEAD = '0' * 64


class DispatchBlocked(RuntimeError):
    """A request cannot legally dispatch."""


class ReceiptIntegrityError(DispatchBlocked):
    """The dispatch journal cannot authenticate its durable receipts."""


class DispatchCancelled(DispatchBlocked):
    """The experiment was cancelled before its next reservation."""


def retryable(call: OllamaCallResult) -> bool:
    return call.status in _TRANSPORT and (
        call.connection_not_established or call.http_status_code in {429, 503}
    )


def uncertain_delivery(call: OllamaCallResult) -> bool:
    code = call.http_status_code
    return call.status in _TRANSPORT and (
        (code is None and not call.connection_not_established)
        or code == 408
        or (code is not None and 500 <= code <= 599 and not retryable(call))
    )


def _verified_model_reply(call: OllamaCallResult, model) -> tuple[OllamaCallResult, bool]:
    if call.status is not OllamaCallStatus.OK:
        return call, True
    try:
        identity = json.loads(call.raw_provider_response_json or "")
    except (TypeError, ValueError):
        identity = None
    if isinstance(identity, dict) and identity.get("model") == model.model_id and all(
        key not in identity or (
            isinstance(identity[key], str) and identity[key].removeprefix("sha256:") == model.digest
        )
        for key in ("digest", "model_digest")
    ):
        return call, True
    # Preserve the raw provider envelope for auditing. Do not expose its output
    # as a scored reply or classify this known HTTP response as retryable.
    return call.model_copy(update={
        "status": OllamaCallStatus.TRANSPORT_ERROR,
        "raw_response_text": None,
        "error_message": "Provider response identity is missing or differs from the requested model.",
    }), False


def request_sha256(request: dict) -> str:
    payload = json.dumps(request, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def prompt_text_sha256(prompt) -> str:
    return request_sha256({"prompt": prompt.user_text, "system": prompt.system_instruction})


class DispatchManifest(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    version: Literal[1]
    run_id: Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$")]
    operation: Operation
    request_sha256: _SHA
    model_id: str
    model_digest: _SHA
    inference_settings: OllamaInferenceSettings
    prompt_text_sha256s: Annotated[tuple[_SHA, ...], Field(min_length=1)]
    max_attempts: Annotated[int, Field(strict=True, gt=0)]
    max_retries: Annotated[int, Field(strict=True, ge=0, le=1)]

    @model_validator(mode="after")
    def check_plan(self) -> DispatchManifest:
        if len(set(self.prompt_text_sha256s)) != len(self.prompt_text_sha256s):
            raise ValueError("The approved logical prompt plan must contain distinct text hashes.")
        if not len(self.prompt_text_sha256s) <= self.max_attempts <= len(self.prompt_text_sha256s) * (1 + self.max_retries):
            raise ValueError("The physical attempt cap does not match the approved prompt plan and retry limit.")
        if self.inference_settings.model_id not in (None, self.model_id):
            raise ValueError("Manifest model and inference settings disagree.")
        return self


class InferenceDispatcher:
    """Operator-owned approvals and a durable SQLite ledger shared across jobs."""

    def __init__(
        self,
        journal_path: Path,
        *,
        integrity_key: bytes,
        approvals: Iterable[tuple[str, bytes]],
        secret_values: Iterable[str] = (),
        resource_probe: Callable | None = None,
    ) -> None:
        if str(journal_path) == ":memory:":
            raise ValueError("Non-demo inference requires a disk-backed attempt journal.")
        if not isinstance(integrity_key, bytes) or len(integrity_key) != 32:
            raise ValueError("The receipt integrity key must contain 32 raw bytes.")
        self._path = Path(journal_path).resolve()
        self._integrity_key = integrity_key
        self._secrets = tuple(secret_values)
        self._resource_probe = resource_probe
        self._approvals = {}
        self._approved_operations: set[Operation] = set()
        run_ids = set()
        for approved_sha, blob in approvals:
            if hashlib.sha256(blob).hexdigest() != approved_sha:
                raise ValueError("Approved manifest bytes do not match the operator's SHA-256.")
            manifest = DispatchManifest.model_validate_json(blob)
            if manifest.run_id in run_ids:
                raise ValueError("Approved run IDs must be unique.")
            run_ids.add(manifest.run_id)
            self._approved_operations.add(manifest.operation)
            self._approvals[approved_sha] = bytes(blob)
        with self._write() as db:
            database_id = db.execute("PRAGMA application_id").fetchone()[0]
            version = db.execute("PRAGMA user_version").fetchone()[0]
            has_objects = db.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone() is not None
            if (database_id, version) == (_LEDGER_APPLICATION_ID, _LEDGER_VERSION):
                self._verified_receipt_head(db)
            elif database_id == _LEDGER_APPLICATION_ID:
                raise DispatchBlocked("The existing dispatch journal has no supported receipt integrity seal.")
            elif database_id or version or has_objects:
                raise ValueError("The inference journal path is already used by another database.")
            else:
                self._initialize_ledger(db)

    def _initialize_ledger(self, db: sqlite3.Connection) -> None:
        db.execute(f"PRAGMA application_id={_LEDGER_APPLICATION_ID}")
        db.execute(f"PRAGMA user_version={_LEDGER_VERSION}")
        db.execute("""
            CREATE TABLE dispatch_runs (
                run_id TEXT PRIMARY KEY, manifest_sha TEXT UNIQUE NOT NULL,
                manifest BLOB NOT NULL, state TEXT NOT NULL, reason TEXT
            )
        """)
        db.execute("""
            CREATE TABLE dispatch_reservations (
                run_id TEXT NOT NULL REFERENCES dispatch_runs(run_id),
                attempt INTEGER NOT NULL, logical_slot INTEGER NOT NULL,
                retry INTEGER NOT NULL CHECK(retry IN (0, 1)), prompt_sha TEXT NOT NULL,
                reserved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY(run_id, attempt), UNIQUE(run_id, logical_slot, retry)
            )
        """)
        db.execute("""
            CREATE TABLE dispatch_receipts (
                run_id TEXT NOT NULL, attempt INTEGER NOT NULL, receipt TEXT NOT NULL,
                retryable INTEGER NOT NULL, ambiguous INTEGER NOT NULL, received_at TEXT NOT NULL,
                receipt_index INTEGER NOT NULL UNIQUE, authenticator TEXT NOT NULL,
                PRIMARY KEY(run_id, attempt),
                FOREIGN KEY(run_id, attempt) REFERENCES dispatch_reservations(run_id, attempt)
            )
        """)
        db.execute("""
            CREATE TABLE dispatch_receipt_head (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                count INTEGER NOT NULL, head TEXT NOT NULL, authenticator TEXT NOT NULL
            )
        """)
        db.execute(
            "INSERT INTO dispatch_receipt_head VALUES (1, 0, ?, ?)",
            (_EMPTY_RECEIPT_HEAD, self._seal("head", [0, _EMPTY_RECEIPT_HEAD])),
        )

    def _seal(self, purpose: str, values: list) -> str:
        payload = json.dumps([purpose, _LEDGER_VERSION, *values], ensure_ascii=True, separators=(",", ":"))
        return hmac.digest(self._integrity_key, payload.encode("utf-8"), "sha256").hex()

    def _verified_receipt_head(self, db: sqlite3.Connection) -> tuple[int, str]:
        failure = "Dispatch receipt integrity verification failed."
        try:
            saved_head = db.execute("SELECT * FROM dispatch_receipt_head WHERE id=1").fetchone()
            if saved_head is None:
                raise ReceiptIntegrityError(failure)
            count, head, seal = saved_head["count"], saved_head["head"], saved_head["authenticator"]
            if not hmac.compare_digest(seal, self._seal("head", [count, head])):
                raise ReceiptIntegrityError(failure)
            entries = db.execute("""
                SELECT c.receipt_index, c.run_id, c.attempt, r.logical_slot, r.retry, r.prompt_sha,
                       r.reserved_at, d.manifest_sha, c.receipt, c.retryable, c.ambiguous, c.received_at,
                       c.authenticator, d.manifest
                FROM dispatch_receipts c LEFT JOIN dispatch_reservations r USING (run_id, attempt)
                LEFT JOIN dispatch_runs d ON d.run_id = c.run_id
                ORDER BY c.receipt_index
            """)
            previous = _EMPTY_RECEIPT_HEAD
            observed = 0
            for observed, row in enumerate(entries, start=1):
                if (
                    row["receipt_index"] != observed
                    or row["manifest"] is None
                    or hashlib.sha256(row["manifest"]).hexdigest() != row["manifest_sha"]
                    or not hmac.compare_digest(row["authenticator"], self._seal("receipt", [previous, *row[:12]]))
                ):
                    raise ReceiptIntegrityError(failure)
                previous = row["authenticator"]
            if observed != count or not hmac.compare_digest(previous, head):
                raise ReceiptIntegrityError(failure)
            return count, head
        except (sqlite3.DatabaseError, TypeError, ValueError) as exc:
            raise ReceiptIntegrityError(failure) from exc

    def verify_receipts(self) -> int:
        """Verify stored receipts and their reservation bindings without starting inference."""
        with self._write() as db:
            return self._verified_receipt_head(db)[0]

    @contextmanager
    def _write(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self._path, timeout=10)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            db.execute("PRAGMA synchronous=FULL")
            db.execute("BEGIN IMMEDIATE")
            yield db

    @property
    def has_approvals(self) -> bool:
        return bool(self._approvals)

    def has_approval_for(self, operation: Operation) -> bool:
        return operation in self._approved_operations

    def open(self, approved_sha, *, operation, request, adapter, model, max_attempts, max_retries):
        blob = self._approvals.get(approved_sha)
        if blob is None:
            raise DispatchBlocked("An operator-approved inference manifest is required.")
        manifest = DispatchManifest.model_validate_json(blob)
        if (
            manifest.operation != operation
            or manifest.request_sha256 != request_sha256(request)
            or manifest.max_attempts != max_attempts
            or manifest.max_retries != max_retries
            or (manifest.model_id, manifest.model_digest) != (model.model_id, model.digest)
            or manifest.inference_settings != adapter.default_inference_settings
            or manifest.inference_settings.endpoint_url != adapter.endpoint_url
        ):
            raise DispatchBlocked("Request, budgets, model or inference settings differ from the approved manifest.")
        try:
            with self._write() as db:
                self._verified_receipt_head(db)
                db.execute(
                    "INSERT INTO dispatch_runs VALUES (?, ?, ?, 'active', NULL)",
                    (manifest.run_id, approved_sha, blob),
                )
        except sqlite3.IntegrityError as exc:
            raise DispatchBlocked("The approved run was already opened and cannot be restarted.") from exc
        return DispatchSession(adapter, dispatcher=self, manifest=manifest)

    def _reserve(self, manifest, digest):
        with self._write() as db:
            self._verified_receipt_head(db)
            row = db.execute(
                "SELECT state, manifest_sha, manifest FROM dispatch_runs WHERE run_id=?", (manifest.run_id,),
            ).fetchone()
            if row is None or row["state"] != "active":
                raise DispatchBlocked("The approved experiment is no longer active.")
            approved = self._approvals.get(row["manifest_sha"])
            if approved != row["manifest"] or DispatchManifest.model_validate_json(approved) != manifest:
                raise DispatchBlocked("Run manifest differs from the operator-approved bytes.")
            if db.execute("""
                SELECT 1 FROM dispatch_reservations r LEFT JOIN dispatch_receipts c
                USING (run_id, attempt) WHERE c.attempt IS NULL LIMIT 1
            """).fetchone():
                raise DispatchBlocked("The inference journal has an unsettled physical reservation.")
            last = db.execute("""
                SELECT r.*, c.retryable FROM dispatch_reservations r JOIN dispatch_receipts c
                USING (run_id, attempt) WHERE run_id=? ORDER BY attempt DESC LIMIT 1
            """, (manifest.run_id,)).fetchone()
            attempt = last["attempt"] + 1 if last else 1
            if attempt > manifest.max_attempts:
                raise DispatchBlocked("Approved physical attempt budget exhausted.")
            if last and digest == last["prompt_sha"]:
                if last["retry"] or not last["retryable"] or not manifest.max_retries:
                    raise DispatchBlocked("The approved retry policy does not permit another physical request.")
                slot, retry = last["logical_slot"], 1
            else:
                slot, retry = (last["logical_slot"] + 1 if last else 0), 0
                if slot >= len(manifest.prompt_text_sha256s) or manifest.prompt_text_sha256s[slot] != digest:
                    raise DispatchBlocked("Prompt text differs from the next approved logical request.")
            db.execute("""
                INSERT INTO dispatch_reservations(run_id, attempt, logical_slot, retry, prompt_sha)
                VALUES (?, ?, ?, ?, ?)
            """, (manifest.run_id, attempt, slot, retry, digest))
        return attempt

    def _settle(self, run_id, attempt, call, *, stop_reason):
        ambiguous = uncertain_delivery(call)
        retry_allowed = retryable(call)
        receipt = sanitize_payload(call.model_dump(mode="json", by_alias=True), self._secrets)
        payload = json.dumps(receipt, ensure_ascii=False)
        with self._write() as db:
            count, previous = self._verified_receipt_head(db)
            reservation = db.execute("""
                SELECT r.logical_slot, r.retry, r.prompt_sha, r.reserved_at, d.manifest_sha
                FROM dispatch_reservations r JOIN dispatch_runs d USING (run_id)
                WHERE r.run_id=? AND r.attempt=?
            """, (run_id, attempt)).fetchone()
            if reservation is None:
                raise DispatchBlocked("No physical reservation matches this receipt.")
            received_at = db.execute("SELECT CURRENT_TIMESTAMP").fetchone()[0]
            index = count + 1
            authenticator = self._seal("receipt", [
                previous, index, run_id, attempt, *reservation, payload, int(retry_allowed),
                int(ambiguous), received_at,
            ])
            db.execute(
                """INSERT INTO dispatch_receipts(
                       run_id, attempt, receipt, retryable, ambiguous, received_at, receipt_index, authenticator
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (run_id, attempt, payload, retry_allowed, ambiguous, received_at, index, authenticator),
            )
            db.execute(
                "UPDATE dispatch_receipt_head SET count=?, head=?, authenticator=? WHERE id=1",
                (index, authenticator, self._seal("head", [index, authenticator])),
            )
            if stop_reason is not None:
                self._end_in_transaction(db, run_id, "halted", stop_reason)

    @staticmethod
    def _end_in_transaction(db, run_id, state, reason):
        db.execute(
            "UPDATE dispatch_runs SET state=?, reason=? WHERE run_id=? AND state='active'",
            (state, reason, run_id),
        )

    def _end(self, run_id, state, reason=None):
        with self._write() as db:
            self._end_in_transaction(db, run_id, state, reason)


def _ram_ok(samples):
    return all(
        sample.used_ram_bytes is not None and sample.available_ram_bytes is not None
        and sample.used_ram_bytes <= MAX_USED_RAM and sample.available_ram_bytes >= MIN_AVAILABLE_RAM
        for sample in samples
    )


class DispatchSession:
    """Adapter-shaped capability scoped to one run. Demo sessions accept only mock HTTP."""

    def __init__(self, adapter, *, dispatcher=None, manifest=None, run_id=None):
        if dispatcher is None and not isinstance(adapter._transport, httpx.MockTransport):
            raise DispatchBlocked("Demo inference requires an HTTP mock transport.")
        self._adapter = adapter
        self._dispatcher = dispatcher
        self._manifest = manifest
        self.run_id = manifest.run_id if manifest is not None else run_id
        self.control_lock = nullcontext()
        self.cancelled = threading.Event()
        self.paused = threading.Event()
        self._halted = False

    @property
    def default_inference_settings(self):
        return self._adapter.default_inference_settings

    @property
    def endpoint_url(self):
        return self._adapter.endpoint_url

    @property
    def halted(self):
        return self._halted

    def fail(self, reason):
        self._halted = True
        if self._dispatcher is not None:
            self._dispatcher._end(self.run_id, "halted", reason)

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if self._dispatcher is not None:
            if self.cancelled.is_set():
                self._dispatcher._end(self.run_id, "cancelled", "operator_cancelled")
            elif exc is not None or self._halted:
                self._dispatcher._end(self.run_id, "halted", "execution_stopped")
            else:
                self._dispatcher._end(self.run_id, "closed")

    def generate(self, prompt, *, model, inference_settings=None):
        settings = inference_settings or self.default_inference_settings
        while True:
            with _PROVIDER_LOCK:
                with self.control_lock:
                    ready = self._ready()
                if ready:
                    sampler = self._preflight(model, settings) if self._manifest is not None else None
                    with self.control_lock:
                        ready = self._ready()
                        if ready and self._dispatcher is not None:
                            try:
                                attempt = self._dispatcher._reserve(self._manifest, prompt_text_sha256(prompt))
                            except ReceiptIntegrityError:
                                self.fail("receipt_integrity_failure")
                                raise
                    if ready:
                        if sampler is None:
                            call = self._adapter.generate(prompt, model=model, inference_settings=settings)
                            call, identity_ok = _verified_model_reply(call, model)
                            self._halted = not identity_ok or uncertain_delivery(call)
                            return call
                        return self._send_and_record(attempt, sampler, prompt, model, settings)
            self.cancelled.wait(0.05)

    def _ready(self):
        if self.cancelled.is_set():
            raise DispatchCancelled("Experiment cancelled before dispatch.")
        if self._halted:
            raise DispatchBlocked("Execution halted after an uncertain attempt, model identity failure or RAM breach.")
        return not self.paused.is_set()

    def _preflight(self, model, settings):
        manifest = self._manifest
        if (model.model_id, model.digest) != (manifest.model_id, manifest.model_digest) or settings != manifest.inference_settings:
            raise DispatchBlocked("Dispatch model or settings differ from the approved manifest.")
        try:
            actual = self._adapter.resolve_exact_model(model.model_id)
        except Exception as exc:
            raise DispatchBlocked("Could not verify the endpoint's exact model identity.") from exc
        if actual.digest != manifest.model_digest:
            raise DispatchBlocked("The endpoint model digest differs from the approved manifest.")
        sampler = ResourceSampler(probe=self._dispatcher._resource_probe)
        if not _ram_ok([sampler.take_sample()]):
            self._halted = True
            self._dispatcher._end(self.run_id, "halted", "ram_limit")
            raise DispatchBlocked("RAM qualification failed before inference.")
        return sampler

    def _send_and_record(self, attempt, sampler, prompt, model, settings):
        # The committed reservation is the dispatch boundary. The provider lock
        # stays held through the response and durable receipt.
        sampler.start()
        try:
            call = self._adapter.generate(prompt, model=model, inference_settings=settings)
        except BaseException:
            self._halted = True
            self._dispatcher._end(self.run_id, "halted", "unsettled_reservation")
            raise
        finally:
            samples = sampler.stop()
        call, identity_ok = _verified_model_reply(call, model)
        if not identity_ok:
            stop_reason = "provider_identity_mismatch"
        elif uncertain_delivery(call):
            stop_reason = "ambiguous_delivery"
        elif not _ram_ok(samples):
            stop_reason = "ram_limit"
        else:
            stop_reason = None
        self._halted = stop_reason is not None
        try:
            self._dispatcher._settle(self.run_id, attempt, call, stop_reason=stop_reason)
        except BaseException:
            self._halted = True
            raise
        return call


def require_inference_session(adapter, operation):
    """Keep the direct adapter path available only to deterministic mock tests."""
    if isinstance(adapter, DispatchSession):
        if adapter._manifest is not None and adapter._manifest.operation != operation:
            raise DispatchBlocked("The approved manifest does not cover this inference operation.")
        return adapter
    if not isinstance(getattr(adapter, "_transport", None), httpx.MockTransport):
        raise DispatchBlocked("Non-demo inference requires a manifest-bound dispatcher session.")
    return DispatchSession(adapter)
