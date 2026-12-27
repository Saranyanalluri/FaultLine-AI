# FaultLine AI — Frontend Quality Audit Report

**Last updated**: 2026-12-23 (F12 browser QA verification)
**Scope**: All 12 frontend modules (F0–F12)
**Automated browser environment**: Windows x64, Node.js 26.15.0, npm 11.6.2, Playwright 1.66.1, Chromium Headless Shell 161.0.8219.4 (installed with `npx playwright install chromium`).

## 1. Summary of Results

| Check Category | Status | Details |
| --- | --- | --- |
| Production build (`npm run build`) | **Verified (Pass)** | Compiled cleanly. |
| Strict TypeScript (`npm run lint`, `tsc --noEmit`) | **Verified (Pass)** | 0 errors. |
| Unit and regression tests (`npm test`) | **Verified (Pass)** | 124/124 passing. |
| Playwright browser tests (`npm run test:browser`) | **Verified (Pass)** | 15/15 passing against the production preview server. |
| P0 documentation check (`python scripts/check_docs.py`) | **Verified (Pass)** | 12 required documents, local links, and P0–P4 traceability. |
| All 12 routes at desktop, tablet, and mobile | **Verified (Pass)** | 1440×900, 768×1024, 390×844. No console errors, page errors, or page-level overflow. |
| Screenshots of all 12 modules | **Captured** | 36 full-page images under `qa-screenshots/desktop/`, `qa-screenshots/tablet/`, and `qa-screenshots/mobile/`. |
| Navigation, filters, dialogs, forms, exports | **Verified (Pass)** | Covered by Playwright browser tests for every module. |
| Keyboard interactions | **Verified (Pass, representative)** | Skip link, sidebar arrow keys, Ctrl+K global search, focus trap, Escape close, mobile drawer. |
| Demonstration mode isolation | **Verified (Pass)** | Opt-in only, not persisted across reload, banner shown, demo exports use `demo-` prefix. |
| Disconnected backend behavior | **Verified (Pass)** | Invalid URL rejected, health probe failure stays in preview, no HTTP calls in preview before probe, no demo fallback. |
| Live computed contrast | **Verified (Pass after fixes)** | All preview text, primary buttons, and chart legends checked; 4 contrast issues fixed. |
| Reduced motion | **Verified (Pass)** | OS `prefers-reduced-motion` and manual override both set transition durations to 0.01 ms. |
| Interactive screen-reader pass (NVDA/VoiceOver/JAWS) | **Not performed** | Headless Chromium is not connected to assistive technology. |
| Other browsers and physical devices | **Not performed** | Chromium only; no Firefox, WebKit/Safari, or physical touch devices. |

## 2. Browser QA Coverage (F12)

### Routes and viewports

Each route was loaded at `1440×900` (desktop), `768×1024` (tablet), and `390×844` (mobile). Every route rendered its expected `h1`, completed lazy loading, and had zero console errors and zero page errors.

| # | Route | Module | Desktop screenshot |
| --- | --- | --- | --- |
| 1 | `/` | Command Center | `qa-screenshots/desktop/command-center.png` |
| 2 | `/policies` | Policy Studio | `qa-screenshots/desktop/policy-studio.png` |
| 3 | `/stress-test` | Stress Test Lab | `qa-screenshots/desktop/stress-test-lab.png` |
| 4 | `/failures` | Failure Explorer | `qa-screenshots/desktop/failure-explorer.png` |
| 5 | `/proofs` | Proof Inspector | `qa-screenshots/desktop/proof-inspector.png` |
| 6 | `/adaptive` | Adaptive Arena | `qa-screenshots/desktop/adaptive-arena.png` |
| 7 | `/minimizer` | Failure Minimizer | `qa-screenshots/desktop/failure-minimizer.png` |
| 8 | `/correction` | Correction Lab | `qa-screenshots/desktop/correction-lab.png` |
| 9 | `/transfer` | Transfer Analysis | `qa-screenshots/desktop/transfer-analysis.png` |
| 10 | `/fairness` | Fairness Auditor | `qa-screenshots/desktop/fairness-auditor.png` |
| 11 | `/experiments` | Experiment Registry | `qa-screenshots/desktop/experiment-registry.png` |
| 12 | `/settings` | System Settings | `qa-screenshots/desktop/system-settings.png` |

Tablet and mobile screenshots use the same file names under `qa-screenshots/tablet/` and `qa-screenshots/mobile/`. These generated screenshots stay local and can be regenerated with `npm run test:browser`.

### Layout overflow investigation

The F10 note about `overflow-x: clip` on `html` and `body` was not treated as proof of correctness. A browser check measured actual element bounding rectangles and scroll widths at all three viewports:

- `document.documentElement.scrollWidth` equals `clientWidth` on all 36 route/viewport combinations.
- No visible element outside an intentional scroll container extends past the viewport.
- Two internal horizontal scroll containers exist on the mobile Proof Inspector (`overflow-x: auto` tables). They scroll within the card and do not cause page overflow.
- Input `scrollWidth` larger than `clientWidth` on Correction Lab is the long placeholder text behavior of native inputs, not layout overflow.
- No page-level overflow bug was found.

### Interactions verified

- **Shell and keyboard**: skip link is the first tab stop; sidebar arrow-key movement; Ctrl+K opens global search, arrow/Enter navigation, Escape closes; System Info dialog traps focus and closes with Escape; 404 route; mobile drawer opens and closes on navigation.
- **Policy Studio**: library search, new draft creation, local draft save, invalid JSON import rejection, tabs, policy export download.
- **Stress Test Lab**: disabled run button, prompt preview disclaimer, save configuration, reset confirmation dialog cancel, configuration export.
- **Failure Explorer**: demo filters, classification filter, reset filters, case selection deep link, detail tabs, not-found case guard (no silent substitution), evidence export.
- **Proof Inspector**: case selection, raw evidence tabs (Metadata, Queries, Solver Response, Witness JSON, Unsat Core JSON, Diagnostics), evidence export.
- **Adaptive Arena and Failure Minimizer**: pair selection, decision search, table view toggle, disabled minimizer run, reduction export.
- **Correction Lab and Transfer Analysis**: disabled run controls, guidance composer input, case comparison selection, attempt-history search, dataset switch including negative delta, table view, exports.
- **Fairness Auditor**: pair search, filter, table view toggle, disabled run control, export.
- **Experiment Registry**: search, status filter, detail selection, export.
- **System Settings**: sidebar layout preference, reduced-motion toggle persistence, endpoint URL validation, save URL, connection probe, reset confirmation, diagnostics recheck, credential-free settings export.
- **Exports**: every tested export dialog marked `credentialsExcluded: true`; demo downloads use the `demo-` filename prefix.

### Demonstration mode and disconnected backend

- New sessions start in Frontend Preview with no demo data and no banner.
- Demo mode needs an explicit action. Reloading clears it because it is session-only and not written to `localStorage`.
- In preview mode, no backend HTTP requests are made.
- `ftp://` endpoint drafts are rejected before any request.
- A failed health check to `http://127.0.0.1:8000` shows “Backend not connected”, stays in Frontend Preview, and does not fall back to demo fixtures.

## 3. Bugs Found and Fixed in F12 Browser QA

1. **“Check connection” ignored a newly typed URL** (`src/features/system-settings/SystemSettingsPage.tsx`, `src/state/AppStateContext.tsx`): the probe callback used the previously saved URL because React state had not updated yet. Fixed by passing the draft URL into `checkBackendConnection(urlOverride)`.
2. **Stale phase label in System Information** (`src/components/layout/SystemInfoDialog.tsx`): still showed F10. Updated to F12.
3. **Primary button contrast below WCAG AA** (`src/components/ui/Button.tsx`): white text on `#8B5CF6` measured 4.05:1. Changed primary background to `#7C3AED` (5.45:1), hover to `#6D28D9`, active to `#5B21B6`. Accent color and design stay the same.
4. **Chart legend text contrast below WCAG AA** (`src/index.css`): Recharts legend text used series color `#8B5CF6` on dark surfaces (4.32:1). Kept colored series swatches and set legend label text to `#CBD5E1` (12.31:1 on `#11151D`).

## 4. F10 Fixes Preserved

- Muted text token upgraded `#64748B` → `#8294AD` (WCAG AA `>= 5.52:1` on all dark surfaces).
- `useFocusTrap` uses `getClientRects().length > 0` instead of `offsetParent`.
- `contentMaxWidthPx` aligned to 1440.
- Duplicate toast on clearing preferences fixed.
- Experiment Registry live-backend failures show `DataStateNotice` with request cancellation.
- `overflow-x: clip` on `html, body` remains as a safeguard; layout was re-checked at the element level.

## 5. Contrast Ratios

| Item | Foreground | Background | Ratio |
| --- | --- | --- | --- |
| Primary button text | `#F8FAFC` | `#7C3AED` | 5.45:1 |
| Chart legend text | `#CBD5E1` | `#11151D` | 12.31:1 |
| Muted text token | `#8294AD` | `#171C26` | 5.52:1 |
| Primary text token | `#F1F5F9` | `#090B10` | 17.97:1 |
| Failure token | `#F87171` | `#090B10` | 7.12:1 |
| Uncertainty token | `#FBBF24` | `#090B10` | 11.79:1 |

## 6. Checks Not Performed

These checks remain outstanding and could not be completed in this environment:

- Interactive screen-reader pass with NVDA, VoiceOver, or JAWS.
- Firefox, WebKit/Safari, or physical mobile/tablet device testing.
- Human visual review beyond the automated Chromium screenshots.
- Exhaustive tab traversal of every form control on every route (representative keyboard, focus-trap, skip-link, and drawer checks passed).
- High-contrast OS mode, 200% browser zoom, and touch gesture testing.
- Network latency and offline-mode behavior beyond the simulated connection-refused probe.
- Full chart tooltip/SVG label contrast in every populated demo chart (sampled legend contrast fixed and checked; token and preview text checks passed).

## 7. Reproduce

```sh
npm ci
npx playwright install chromium
npm run build
npm run lint
npm test
npm run test:browser
python scripts/check_docs.py
```
