# P12 mock rehearsal

Full P9 acceptance and organizer compliance remain pending. The offline rehearsal uses manufactured scholarship records at the proposed cohort sizes. It never reads the research lockbox or makes a network model request. It creates a new disposable ledger and leaves the existing P5-P7 evidence untouched. Synthetic correction source replies are marked demo fixtures.

| Phase | Pairs | Physical attempts including retries | Per arm or profile | Execution Z3 invocations | Execution Z3 checks |
| --- | ---: | ---: | ---: | ---: | ---: |
| A, correction | 24 | 96 | 48 | 48 | 96 |
| B, transfer | 40 | 160 | 80 | 40 | 80 |
| C, fairness | 16 | 64 | 32 | 32 | 64 |
| Total | 80 | 320 | | 120 | 240 |

- The mock returns an explicit HTTP 503 on the first attempt of every logical slot. The second scripted reply completes the slot. All 160 retries and 320 authenticated receipts reconcile to exact manifest prompt order and arm budgets. Scripted replies are not measured accuracy or fairness results.
- Admission rehashes the cohort, companion and dispatcher manifests, evidence-derived guidance and split check record before dispatch. The guidance provenance digest binds the complete frozen deterministic artifact and exact manufactured discovery evidence. The zero auxiliary-call budget rejects generation before any provider call.
- Transfer includes ten cases per oracle verdict. Critical fixture split checks clear. A copied fact pattern under a new policy and case ID is rejected. Held-out records are rejected from discovery prompt building and corrective guidance construction.
- Fairness schedules eight pairs per contrast across four oracle verdicts, with opposite profile order for the two cases in each cell. No base is reused. Cohort preparation charged 16 base-generation invocations, or 32 queries. Runtime charged 32 pair-proof invocations, or 64 queries. A combined cap of 48 invocations admits both stages, and a cap of 47 rejects them. The separate transfer preparation charged 40 invocations, or 80 queries. All oracle query timeouts are 1,000 ms.
- This utility uses the product Z3 oracle, prompt builders, pair checks, arm evaluator and approved dispatcher. Its cohort scheduling is offline glue. A live cohort runner with a prospectively approved wall-clock stop, true custodian artifacts, resource enforcement and exact approval has further work.

## Reproduce in PowerShell

From the checkpoint checkout, set `$python` to the existing Python 3.11 virtual environment executable if the environment lives in another worktree.

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
$env:PYTHONPATH = (Join-Path (Get-Location) 'backend\src')
$out = Join-Path $env:TEMP ('faultline-p12-mock-' + [guid]::NewGuid().ToString('N'))
& $python scripts/p12_mock_rehearsal.py $out
Get-ChildItem $out -Filter '*.json' | Get-FileHash -Algorithm SHA256
```

## Future resource qualification commands

These commands do not dispatch inference. Host mode samples RAM without contacting Ollama. Loaded mode checks the already resident CPU model before and after sampling using local `GET /api/ps`. A load, if needed, requires its own authorization and is outside rehearsal. Store qualification JSON outside research evidence.

```powershell
& $python scripts/p12_resource_qualification.py host
& $python scripts/p12_resource_qualification.py loaded
```

Both modes take 11 samples at 0.5 s intervals. Loaded mode requires the exact pinned digest, context 4096, and zero VRAM. Qualification fails on missing measurements, used RAM above 12,000,000,000 bytes, available RAM below 3,000,000,000 bytes or a changed resident model profile. A successful snapshot does not replace continuous runtime monitoring. The rehearsal injected RAM readings and did not qualify the live host.
