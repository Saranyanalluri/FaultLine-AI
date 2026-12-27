# FaultLine AI — Experiment Registry & System Settings Schema (Provisional F8)

> Schema versions: `0.1.0-provisional` (`REGISTRY_SCHEMA_VERSION`, `SETTINGS_SCHEMA_VERSION`)
> Source types: `src/types/registrySettings.ts`

## Experiment Registry Principles

1. **Unified History with Explicit Provenance**: Local drafts (`faultline.experimentDrafts.v1`), demonstration fixtures (`DEMO_FIXTURE`), and future backend records (`BACKEND_VERIFIED`) are clearly tagged with separate `source`, `status`, and `provenance` fields. Local drafts are never presented as executed runs.
2. **Reproducibility Without Fabrication**: Unknown solver versions, backend commit SHAs, or timestamps remain `null` (`—`).
3. **Immutable Non-Draft Records**: Rename and delete actions apply strictly to browser-local drafts (`source === 'local_draft'`).
4. **Credential-Free Exports**: JSON exports recursively strip credential-like keys and prefix `DEMO_FIXTURE` filenames with `demo-`.

## System Settings & Local Storage Keys

| Key | Purpose | Secrets Stored? |
| --- | --- | --- |
| `faultline.preferences.v1` | Sidebar layout, reduced motion override, backend URL draft | Never |
| `faultline.executionDefaults.v1` | Default provider/model draft and conservative execution resource limits | Never |
| `faultline.policyDrafts.v1` | Browser-local Policy Studio drafts | Never |
| `faultline.experimentDrafts.v1` | Browser-local Stress Test Lab drafts | Never |

Session-only `WorkspaceMode` is intentionally **never** persisted in `localStorage`.

## Provisional FastAPI Endpoints

- `GET /registry/experiments`
- `GET /registry/experiments/{experiment_id}`
- `GET /registry/experiments/{experiment_id}/export`

All endpoints return `DataProvenance.UNAVAILABLE` when no backend base URL is configured.
