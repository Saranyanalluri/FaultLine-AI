# FaultLine AI

FaultLine AI is a GenAI reasoning stress-testing project. It uses synthetic scholarship cases and a Z3 oracle to distinguish eligibility, ineligibility, insufficient information, and contradictory facts.

The React and TypeScript frontend implements 12 routes with opt-in demonstration data. Backend phases P0–P5 cover the policy contract, FastAPI policy and oracle endpoints, seeded synthetic mutations, deterministic scored prompts, evidence preservation, and a library-only local Ollama adapter. P6 adds the adaptive and random search runners, matched physical attempt budgets, and journal-based recovery. Live inference runs through Python. The dashboard's demonstration views remain separate from measured results.

## Verified P5 discovery pilot

The approved Windows CPU pilot evaluated 24 synthetic discovery cases with local `llama3.2:3b`. Offline replay reproduced the Z3 labels, prompt hashes, parsed responses, and metrics from the original evidence.

| Measure | Verified result |
| --- | --- |
| Correct decisions | 17/24 (70.8%) |
| Wrong valid decisions | 7/24, including six missed contradictions |
| Physical model requests | 24, with zero retries |
| Median / p95 model latency | 9.71 s / 11.60 s |
| Peak system RAM used | 13.68 GB |

These are descriptive results for one model and one selected discovery suite. The raw pilot bundle stays local. See the [decision register](docs/DECISIONS.md#d34--measured-p5-pilot-results-and-proposed-final-settings-proposed-not-frozen).

## P6 partial experimental results

The authorized segments reconciled to 219 of 240 planned physical attempts before the continuation reached the RAM ceiling. Seeds 11 and 12 completed. Seed 13 remains partial. The full comparison is inconclusive. The earlier invalidated operational launch is excluded. The final 21-attempt recovery awaits manifest approval and fresh loaded RAM qualification. See the [P6 partial results and evidence reconciliation](docs/P6_RESULTS.md).

## P7 offline failure minimization

The backend reduces verified discovery failures with deterministic edits, fresh Z3 checks, mocked model responses and auditable reduction traces. P7 outputs are illustrative. See the [failure minimizer contract](docs/ADAPTIVE_MINIMIZER_SCHEMA.md#p7-offline-execution).

## Requirements

- Node.js `^20.19.0 || >=22.12.0` (LTS 22 or newer recommended).
- npm `>=10.0.0`.
- Python 3.11 for the backend package only.
- Windows x64, macOS, or Linux. The commands use npm scripts that work on Windows.

## Install frontend dependencies

Dependencies are locked with `package-lock.json`. Use npm only.

```sh
npm ci
```

For local dependency updates, use `npm install`. Do not use `--legacy-peer-deps` or `--force`.

## Backend service and experiment library (Python 3.11)

The backend uses exact pins in `backend/requirements.txt` and `backend/requirements-dev.txt`, including `z3-solver==5.5.0.0`. Docker is optional and is not required.

Windows:

```sh
py -3.11 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements-dev.txt
backend/.venv/Scripts/python.exe -m pytest backend
```

POSIX:

```sh
python3.11 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
backend/.venv/bin/python -m pytest backend
```

Run the minimal local service from the repository root:

```sh
backend/.venv/Scripts/python.exe backend/run_service.py
```

The service binds `127.0.0.1:8000` by default and reads server-side environment variables only. It does not read `.env` files. `GET /health` reports `degraded` with `z3Available: true` and `ollamaAvailable: false` because the HTTP service exposes no model inference endpoint.

Backend tests cover the Z3 oracle, mutation validity, lockbox isolation, prompt rendering, provider contracts, physical attempt accounting, and recovery. Live Ollama tests are opt-in through `FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS=true`. Archive-replay tests require the private local evidence files and skip when those files are absent. See the [backend guide](backend/README.md) for commands and limits.

Print the proposed P5 pilot plan without calling a model:

```sh
backend/.venv/Scripts/python.exe backend/run_pilot.py
```

After explicit approval only, run the local pilot (requires `FAULTLINE_PILOT_APPROVED=true`):

```sh
FAULTLINE_PILOT_APPROVED=true backend/.venv/Scripts/python.exe backend/run_pilot.py --run --output-dir pilot-results
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server on port 3000. |
| `npm run build` | Create the production build in `dist/`. |
| `npm run preview` | Preview the production build locally. |
| `npm run lint` | Run strict TypeScript checks with no output files. |
| `npm test` | Run frontend unit and regression tests with the Node test runner. |
| `npm run test:browser` | Build and run Playwright Chromium QA tests against the production preview. |
| `npm run clean` | Remove `dist/`. |

### Browser QA tests

`npm run test:browser` needs the Playwright Chromium browser binary. Install it once with:

```sh
npx playwright install chromium
```

The browser tests start the production preview on port `4173`, check all 12 routes at desktop, tablet, and mobile sizes, and save local screenshots to `docs/qa-screenshots/`. Run `python scripts/check_docs.py` to validate the P0 documentation.

## Configuration and secrets

- The frontend does not read `.env` files.
- The frontend does not collect, store, or export API keys, tokens, or provider credentials.
- The backend reads secrets only from server-side process environment variables. API responses and exports redact configured secret values.
- The backend URL is entered at runtime in **System Settings**. It is saved only as a browser-local draft.
- Do not commit secrets, `.env` files, local databases, model weights, or unpublished evaluation data.

## Modules

All twelve routes are available: Command Center (`/`), Policy Studio (`/policies`), Stress Test Lab (`/stress-test`), Failure Explorer (`/failures`), Proof Inspector (`/proofs`), Adaptive Arena (`/adaptive`), Failure Minimizer (`/minimizer`), Correction Lab (`/correction`), Transfer Analysis (`/transfer`), Fairness Auditor (`/fairness`), Experiment Registry (`/experiments`), and System Settings (`/settings`).

See `docs/STATE.md`, `docs/FRONTEND_ARCHITECTURE.md`, `docs/HANDOVER.md`, and `docs/ROADMAP.md` for details.
