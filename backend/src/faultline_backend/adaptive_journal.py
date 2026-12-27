"""Incremental local evidence for approved P6 runs."""

import hashlib
import json
import sqlite3
from contextlib import closing
from pathlib import Path

from .redaction import sanitize_payload


def canonical_bytes(payload: object) -> bytes:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


class ComparisonJournal:
    def __init__(self, path: Path, secret_values: tuple[str, ...]) -> None:
        # An existing run is never overwritten or silently resumed.
        path.parent.mkdir(parents=True)
        self.path = path
        self.secret_values = secret_values
        with closing(sqlite3.connect(path)) as db, db:
            db.execute("PRAGMA synchronous=FULL")
            db.execute("CREATE TABLE events (sequence INTEGER PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, sha256 TEXT NOT NULL)")

    def append(self, kind: str, payload: dict) -> None:
        sanitized = sanitize_payload(payload, self.secret_values)
        self._append(kind, sanitized)

    def begin(self, manifest: dict, approval: dict, digest: str) -> None:
        # An approved, synthetic manifest must be retained byte-for-byte in canonical form.
        # Refuse secrets instead of redacting the object the approval identifies.
        if sanitize_payload(manifest, self.secret_values) != manifest:
            raise ValueError("The approved manifest contains material that requires redaction.")
        payload = {"manifest": manifest, "approval": sanitize_payload(approval, self.secret_values), "manifestSha256": digest}
        self._append("run_started", payload)

    def _append(self, kind: str, payload: dict) -> None:
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("PRAGMA synchronous=FULL")
            db.execute("BEGIN IMMEDIATE")
            last = db.execute("SELECT sequence, sha256 FROM events ORDER BY sequence DESC LIMIT 1").fetchone()
            sequence, previous = last if last else (0, "")
            row = {"sequence": sequence + 1, "previous": previous, "kind": kind, "payload": payload}
            db.execute("INSERT INTO events VALUES (?, ?, ?, ?)", (
                row["sequence"], kind, canonical_bytes(payload).decode("utf-8"),
                hashlib.sha256(canonical_bytes(row)).hexdigest(),
            ))


def read_comparison_journal(path: Path) -> list[dict]:
    """Check every recorded event and identify an interrupted run's valid prefix."""
    events = []
    previous = ""
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        for sequence, kind, serialized, digest in db.execute("SELECT * FROM events ORDER BY sequence"):
            row = {"sequence": sequence, "previous": previous, "kind": kind, "payload": json.loads(serialized)}
            if sequence != len(events) + 1 or hashlib.sha256(canonical_bytes(row)).hexdigest() != digest:
                raise ValueError("P6 journal event chain is invalid.")
            if sequence == 1 and (
                kind != "run_started"
                or hashlib.sha256(canonical_bytes(row["payload"]["manifest"])).hexdigest() != row["payload"]["manifestSha256"]
                or row["payload"]["approval"]["manifestSha256"] != row["payload"]["manifestSha256"]
            ):
                raise ValueError("P6 journal approval does not match the recorded manifest.")
            events.append(row)
            previous = digest
    return events


def unmatched_reservations(events: list[dict]) -> list[dict]:
    """Return charged requests whose delivery cannot be established after a stop."""
    outstanding: dict[tuple[int, str, int], dict] = {}
    for event in events:
        if event["kind"] not in {"reserved", "attempt_finished"}:
            continue
        payload = event["payload"]
        key = (payload["seed"], payload["arm"], payload["physicalIndex"])
        if event["kind"] == "reserved":
            if key in outstanding:
                raise ValueError("Duplicate P6 attempt reservation.")
            outstanding[key] = payload
        else:
            reserved = outstanding.pop(key, None)
            if reserved is None or (reserved["caseId"], reserved["logicalIndex"]) != (
                payload["caseId"], payload["logicalIndex"]
            ):
                raise ValueError("P6 attempt response does not match its reservation.")
    return list(outstanding.values())
