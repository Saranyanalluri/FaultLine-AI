# Local setup and production build

## Local demo

Use Python 3.11 and Node.js 20.19+ within the 20 series or 22.12+. In the repository or archive root, create a virtual environment and install the exact backend pins. Start an explicitly marked mock backend with in-memory application state.

```powershell
py -3.11 -m venv backend/.venv
$python = (Resolve-Path 'backend/.venv/Scripts/python.exe').Path
& $python -m pip install -r backend/requirements.txt
$env:PYTHONPATH = Join-Path (Get-Location) 'backend/src'
$env:FAULTLINE_HOST = '127.0.0.1'
$env:FAULTLINE_PORT = '8000'
$env:FAULTLINE_ALLOW_REMOTE_BIND = 'false'
$env:FAULTLINE_CORS_ORIGINS = 'http://127.0.0.1:4173'
$env:FAULTLINE_ENABLE_LIVE_OLLAMA_TESTS = 'false'
& $python -m faultline_backend.api.main --mock-e2e --db-path ':memory:'
```

In a second PowerShell terminal from the repository or archive root, install frontend dependencies from the lockfile, build and serve only on loopback.

```powershell
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open `http://127.0.0.1:4173`. In System Settings, use `http://127.0.0.1:8000` for the backend. Check the mock/demo provenance badge before recording. Shut down both terminal processes after the demo. The development server command in the source package is unsuitable for this release demo because it binds all interfaces by default.

The build writes static files to `dist/`. For a portable release use the distributed production build archive. The source and package lock remain sufficient to build it again. Configure the API URL in the browser only. Keep the operator manifests, real journals and integrity key outside this demo.
