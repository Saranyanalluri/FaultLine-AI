# FaultLine AI — Security

## Local release posture

The GHCI release uses production frontend assets and a loopback FastAPI service with an exact CORS allowlist. Its demonstration provider uses in-process mock transport and in-memory storage. Private evidence, integrity keys and held-out inputs remain outside the release. No public deployment authentication is included. See [release handover](RELEASE_HANDOVER.md).

## Historical P1?P5 security status

The repository contains a React frontend and a Python 3.11 P1–P4 backend with prepared P5 pilot code (`backend/`). P1 includes a local FastAPI service with `/health` and policy read/validation endpoints, server-side env-only configuration, response/export redaction, lockbox isolation, and the Arena snapshot contract. P2 adds the pinned local Z3 oracle (`/oracle/verify`), deterministic lockbox-safe prompts, outcome event types, and attempt accounting. P3 adds seeded synthetic dataset generation, all 14 mutation categories, validation/deduplication/lineage/signatures/manifests, in-memory raw-evidence preservation, protocol freeze checks, and provider access approval rules. P4 adds a library-only local Ollama adapter with model discovery, exact model identity, configurable settings/timeouts, strict response parsing, Z3 evaluation, extended raw evidence with latency, and population scorecards. P5 adds a prepared discovery-only pilot with an approval gate, exact model digest pin, fixed settings, raw-evidence results, and system CPU/RAM sampling; the live pilot has not run. No database, authentication system, HTTP model endpoint, or real API credentials exist in the repository. A static audit of frontend source and build output found no secret values, private keys, source maps, or `.env` files.

## Credential Policy

- The frontend never reads `.env` files and never collects or stores API keys, bearer tokens, or provider credentials.
- All provider credentials stay server-side in process environment variables or a secret store. The P1 backend never reads `.env` files.
- Do not commit `.env` files, `.pem` or `.key` files, local databases, model weights, or unpublished evaluation data.
- `.env.example` contains comments only. `.gitignore` excludes env files, keys, local databases, and build output.
- All JSON exports strip credential-like keys recursively. Demo exports use a `demo-` filename prefix.
- Backend secrets use `SecretStr`, are excluded from `public_config()` and `/health`, and are replaced with `[REDACTED]` in JSON responses and exports. Tests verify that configured secret values never appear in responses or exports, including oracle error messages. P4 sends a configured Ollama API key only as an Authorization header to the approved endpoint and redacts configured secret values from raw provider text, stored provider JSON, and error messages. No paid API or remote provider was called; one opt-in local Ollama smoke evaluation ran.

## Transport and API Rules

- Only `http://` and `https://` backend base URLs are accepted. Other schemes are treated as unconfigured and never passed to `fetch`.
- Requests have a default 5000 ms timeout, support caller cancellation, and validate JSON responses at runtime.
- Failed live-backend requests return explicit errors and never fall back to demonstration data.
- Recommended backend headers include `Content-Type: application/json; charset=utf-8`, `x-request-id`, and restrictive CORS allowing only configured frontend origins.
- Error messages from FastAPI/Pydantic payloads are truncated and rendered as plain text.
- Model outputs and event messages are treated as untrusted plain text. The source audit forbids `dangerouslySetInnerHTML`, `.innerHTML` assignment, `eval`, and `new Function`.

## Phase Separation

- `FRONTEND_PREVIEW` performs no HTTP requests.
- `DEMO_FIXTURES` is session-only and requires explicit user action.
- `LIVE_BACKEND` is entered only after a successful health check and never substitutes demo data on failure.
- Backend URLs are stored only as a browser-local draft and are omitted from settings exports.

## Implemented P1–P4 Backend Security Controls

- Local single-user use is the default. Multi-user auth and deployment design remain pending.
- Bind to `127.0.0.1` by default. Non-loopback hosts require `FAULTLINE_ALLOW_REMOTE_BIND=true` and explicit recorded approval.
- CORS is restricted to configured http(s) origins; wildcard `*` is rejected and credentials are not allowed.
- Provider credentials are read only from server-side environment variables and never echoed in API responses or exports.
- `x-request-id` is added to responses; JSON responses are sanitized recursively.
- Unknown explicit policy IDs return `404`; validation failures return `422`.
- Sequential local execution is enforced (`FAULTLINE_MAX_CONCURRENCY=1`); remote Ollama is rejected without an approval flag.
- The Z3 oracle runs locally with a bounded per-query timeout (`FAULTLINE_SOLVER_TIMEOUT_MS`, default 5000 ms, maximum 60000 ms). Solver timeout, `UNKNOWN`, and execution errors return non-verdict statuses and are redacted like all JSON responses.
- Prompt construction accepts only discovery-safe projections. Held-out records raise `LockboxIsolationError`. Split audits check normalized facts and declared lineage and archetype IDs in addition to record IDs and dataset seeds. P6 only accepts its independently reproduced discovery pool.
- P3 provider access rules allow loopback Ollama endpoints without extra approval, require specific recorded approval for remote Ollama endpoints and free API providers, and reject paid services regardless of approval. `BackendSettings` derives a remote approval record only from the explicit env flag and exposes an access decision.
- P3 raw evidence records reject formal verdicts on non-verdict oracle statuses, and in-memory evidence/change logs are append-only with explicit missing-ID errors. No credentials are included in generated datasets, manifests, prompts, or raw evidence by construction.
- P4 `ollama_adapter.py` calls only an approved Ollama endpoint under P3 rules (loopback allowed; remote requires matching recorded approval; endpoints with embedded credentials rejected). Provider payloads are validated at runtime before use; missing measurements stay `null`. Request and connect timeouts are bounded. Raw response text, stored provider JSON, and error messages pass through configured-secret redaction. P4 evaluation rejects held-out lockbox records before any solver or model call, and `RawEvidenceRecord` keeps formal Z3 verdicts separate from model verdicts and parsing outcomes. Persistent evidence storage remains pending.
- P5 `pilot.py` blocks live inference unless `FAULTLINE_PILOT_APPROVED=true` is set after approval. The pilot config must use the discovery partition and a loopback Ollama endpoint, pins the exact model ID and digest before any prompt is sent, keeps settings fixed for the whole run, and rejects held-out records. Raw evidence and results are written as redacted JSON under gitignored `pilot-results/`. CPU/RAM sampling uses standard-library OS interfaces only and does not read process contents or credentials.

## Proposed Backend Security Requirements

These remain proposed and not implemented:
- Multi-user authentication and deployment hardening.
- General registry persistence and public evidence endpoints. P6 has a private, gitignored SQLite journal with configured-secret redaction, immutable manifest approval binding and a locally verifiable event chain.

## Dependency and Build Security

- npm is the only supported package manager. Use `npm ci` from the committed `package-lock.json`.
- Do not use `--legacy-peer-deps` or `--force`.
- Remove unused packages to reduce attack surface. `express`, `dotenv`, and `@google/genai` were removed in F11.

## Reporting

There is no public deployment. Obtain explicit authorization before publishing, pushing, or deploying. Report suspected secret exposure before any other action.
