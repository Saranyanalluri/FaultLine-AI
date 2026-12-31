# GHCI release handover

The release is a local, single-user demo with a production frontend build. Verified P5–P7 evidence and P8–P11 mock demonstrations are labeled separately. [Research results](RELEASE_RESULTS.md) · [Demo sequence](SUBMISSION_DEMO.md)

## Security and operations

- Run the frontend and API on loopback. Configure an exact CORS origin. The local demo has no deployment authentication boundary. Use the preview command in [local setup](RELEASE_SETUP.md), since the development command binds all interfaces.
- The demo provider is a deterministic in-process mock transport with in-memory application storage. Ollama, tokens, user data and live approvals are unnecessary to run the demo. Production frontend assets contain no configured secrets.
- Exclude raw journals, provider or model cache files, credentials, receipt keys, lockbox inputs and unpublished approvals from release archives. Stop the two owned processes after recording.
- Review the demo video and attachments for private paths, data and logs before upload. The organizer portal determines submission format, deadline and audience access. Publishing and any change in repository visibility require owner authorization.

## Reproducibility

- The source commit, npm lockfile and Python dependency pins identify the public build. Build using `npm ci`, `npm run build` and `npm run lint`. Archive hashes identify the delivered bytes. A production bundle is independent of the original dependency caches.
- Historical replay uses the preserved private evidence and protected code checkpoint. The repository documents the [P6 replay lane](P6_REPLAY_CONTRACT.md) and [P7 evidence](P7_LIVE_RESULTS.md). The result cards expose only aggregate measures. They do not substitute for authorized raw-evidence replay.
- Windows Chromium is the final release smoke target. Previous wider integration evidence remains in the [integration audit](INTEGRATION_FINAL_AUDIT.md). A release smoke check does not extend verified evidence to new providers, deployment configurations or live P8–P11 research.

## Separate P12 lane

P12 is unrun. Its immutable research manifests bind the clean checkpoint `b3a118c1ec9aaadc2266907894783eef191c8fe3`. Keep that detached checkout and the private approval bundle. Do not point the P12 runner at this release commit. The Phase A conditional approval, organizer/custodian gates, externally retained receipt checkpoints and loaded-model qualification remain in effect. Phase B and C need separate exact approvals. The [mock rehearsal](P12_MOCK_REHEARSAL.md) documents budget behavior only.

## Release artifact layout

The local release distributes an allowlisted source archive, a production frontend archive and SHA-256 checksums. Start the local API with the source archive. The submission documents provide the results, architecture, setup, security boundaries and demo narration. No release artifact contains the research lockbox or runner approvals.

## Final local release checks

The Windows production build and TypeScript check passed using Node 26.15.0, npm 11.6.2 and the committed lockfile. Vite reported one JavaScript chunk above its 500 kB warning threshold. The production asset archive preserves the tested output.

The focused Chromium release smoke loaded the built frontend against an in-memory FastAPI mock backend and exercised the backend-driven routes without fallback. The API smoke verified Z3 availability, the mock provider, and rejection of an unapproved CORS origin. The two owned servers were stopped. No live inference or full regression suite was run for this release check.
