# Reviewer startup · Windows PowerShell

Requirements are Python 3.11 (tested with 3.11.9), Node.js `^20.19.0 || >=22.12.0`, npm 10+, and about two free localhost ports. Use npm with the included lockfile. First-time dependency installation may require access to the normal package registries. No Ollama installation, private files, provider account or API key is needed.

## Get the exact release

Use an account authorized to read the repository if prompted. Clone a new worktree and pin the application to the tested release commit.

```powershell
git clone https://github.com/Saranyanalluri/FaultLine-AI.git FaultLineAI
if ($LASTEXITCODE -ne 0) { throw 'Repository clone failed' }
Set-Location FaultLineAI
git checkout --detach d4e48e083da4c6a3ccea600ead27d3c0a0b2728a
if ($LASTEXITCODE -ne 0) { throw 'Release checkout failed' }
(Get-Location).Path
```

## Terminal 1 · local API with controlled mock inference

Set the working directory to the printed `FaultLineAI` path. Keep this terminal open during the demo.

```powershell
Set-Location '<printed FaultLineAI directory>'
py -3.11 -m venv backend/.venv
if ($LASTEXITCODE -ne 0) { throw 'Virtual environment creation failed' }
$python = (Resolve-Path 'backend/.venv/Scripts/python.exe').Path
& $python -m pip install -r backend/requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Pinned Python dependency installation failed' }
$env:PYTHONPATH = Join-Path (Get-Location) 'backend/src'
$env:FAULTLINE_HOST = '127.0.0.1'
$env:FAULTLINE_PORT = '8000'
$env:FAULTLINE_ALLOW_REMOTE_BIND = 'false'
$env:FAULTLINE_CORS_ORIGINS = 'http://127.0.0.1:4173'
$env:FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS = 'false'
$env:FAULTLINE_REMOTE_OLLAMA_APPROVED = 'false'
$env:FAULTLINE_OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
& $python -m faultline_backend.api.main --mock-e2e --db-path ':memory:'
```

## Terminal 2 · build and serve the frontend

```powershell
Set-Location '<printed FaultLineAI directory>'
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Production build failed' }
npm.cmd run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

The production build uses the committed npm lockfile. If the submitter also supplies the independently verified frontend archive, it may replace the local build output after its SHA-256 is checked against the submission package inventory.

## Browser and expected checks

- Open `http://127.0.0.1:4173/settings`. Enter `http://127.0.0.1:8000` as the API base URL, select **Check connection**, then **Use live backend**. The browser label describes the local HTTP connection. The model provider is still mocked.
- In a third terminal or before opening the browser, use the following read-only probes.

```powershell
Invoke-RestMethod 'http://127.0.0.1:8000/health'
Invoke-RestMethod 'http://127.0.0.1:8000/providers' | Select-Object label, message
```

Expect `z3Available: true`, `ollamaAvailable: false`, and `Local Ollama (mock E2E)`. A health status of `degraded` is expected with no live provider. Stop both owned terminals with Ctrl+C after the demo. Keep networking on loopback.


## Reproducing the research record

The reviewer demo uses controlled mock replies and does not rerun the model experiments. The [research results](RESEARCH_RESULTS.md) state the live experimental denominators. Authorized read-only replay requires the preserved private evidence and protected checkpoint. The [P6 replay contract](../P6_REPLAY_CONTRACT.md) and [P7 live results](../P7_LIVE_RESULTS.md) provide the provenance and reconciliation details. Keep the raw evidence, lockbox, local credentials and integrity keys out of GitHub publication.

## Submission checks

- Confirm the submitted repository is accessible to the organizer account or use the portal-supplied source archive.
- Use the [six-criterion presentation](SLIDE_CONTENT.md) and [4m30s narration](DEMO_SCRIPT.md). Show the mock label whenever the prototype displays illustrative outputs.
- Confirm video time and size in the participant portal. The project target is a 4m30s MP4 at or below 100 MB. Redact personal paths, credentials and any private evidence from the recording.
- Confirm the result cards cite live P5?P7 only. Label P8?P11 as mock-validated and P12 as deferred and unrun.
