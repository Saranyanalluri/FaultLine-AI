"""Check required P0 documents, local links, and phase-gate traceability."""

import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
REQUIRED = (
    "AGENTS.md",
    "README.md",
    "DEVELOPMENT_LOG.md",
    "docs/STATE.md",
    "docs/REQUIREMENTS.md",
    "docs/ARCHITECTURE.md",
    "docs/ROADMAP.md",
    "docs/EXPERIMENT_PROTOCOL.md",
    "docs/ACCEPTANCE_CRITERIA.md",
    "docs/SECURITY.md",
    "docs/RESPONSIBLE_AI.md",
    "docs/DECISIONS.md",
)
PHASES = {f"P{index}" for index in range(5)}
LINK = re.compile(r"\[[^\]\n]+\]\(([^)\n]+)\)")
REQUIREMENT = re.compile(r"^\|\s*(R\d{2})\s*\|[^|]+\|\s*(P[1-4])\s*\|", re.MULTILINE)
CHECK = re.compile(r"^\|\s*(P[0-4])\s*\|\s*(P[0-4]\.\d+)\s*\|\s*([^|]+)\|", re.MULTILINE)
PHASE_ROW = re.compile(r"^\|\s*(P[0-4])\s*\|", re.MULTILINE)


def check_documents() -> list[str]:
    errors = []
    documents = {}
    for name in REQUIRED:
        path = ROOT / name
        if not path.is_file():
            errors.append(f"Missing required document: {name}")
            continue
        content = path.read_text(encoding="utf-8")
        documents[name] = content
        if not content.startswith("# "):
            errors.append(f"Missing document title: {name}")
        for destination in LINK.findall(content):
            if destination.startswith(("https://", "http://", "#")):
                continue
            target = destination.partition("#")[0]
            if not (path.parent / target).is_file():
                errors.append(f"{name}: broken local link {destination}")

    for name in ("docs/ROADMAP.md", "docs/STATE.md"):
        rows = PHASE_ROW.findall(documents.get(name, ""))
        if set(rows) != PHASES or len(rows) != len(PHASES):
            errors.append(f"{name}: expected one row for each phase P0 through P4")

    requirements = REQUIREMENT.findall(documents.get("docs/REQUIREMENTS.md", ""))
    expected_phases = dict(requirements)
    if not requirements or len(requirements) != len(expected_phases):
        errors.append("Requirements table must contain unique requirement IDs")

    checks = CHECK.findall(documents.get("docs/ACCEPTANCE_CRITERIA.md", ""))
    if {phase for phase, _, _ in checks} != PHASES:
        errors.append("Acceptance criteria must cover phases P0 through P4")
    check_ids = set()
    first_checked = {}
    for phase, check_id, reference in checks:
        if check_id in check_ids or check_id.split(".")[0] != phase:
            errors.append(f"Invalid or duplicate check ID: {phase} {check_id}")
        check_ids.add(check_id)
        for requirement in reference.split():
            if phase == "P0" and requirement == "All":
                continue
            if requirement not in expected_phases:
                errors.append(f"{check_id}: unknown requirement {requirement}")
                continue
            first_checked[requirement] = min(phase, first_checked.get(requirement, phase))

    for requirement, phase in expected_phases.items():
        if first_checked.get(requirement) != phase:
            errors.append(f"{requirement}: first acceptance check must be in {phase}")
    return errors


if __name__ == "__main__":
    issues = check_documents()
    if issues:
        print("\n".join(issues))
    else:
        print(f"PASS: {len(REQUIRED)} required documents, local links, and phase-gate traceability")
    raise SystemExit(bool(issues))
