# FaultLine AI — Frontend Architecture

## Design Principles

1. **Scientific Integrity**: The UI never fabricates measurements, solver verdicts, or backend health. Every metric slot carries an explicit `DataProvenance` state (`BACKEND_VERIFIED`, `DEMO_FIXTURE`, `UNAVAILABLE`, `PENDING`, `FAILED`). Unavailable values are `null` (`—`), never coerced to `0`.
2. **Strict Outcome Separation**: Formal Z3 entailment verdicts (`ELIGIBLE`, `NOT_ELIGIBLE`, `UNDETERMINABLE`, `CONTRADICTORY`) are modeled separately from execution/parsing errors (`SOLVER_TIMEOUT`, `SOLVER_UNKNOWN`, `MALFORMED_MODEL_RESPONSE`, `EXECUTION_ERROR`).
3. **Strict Mode Isolation**: `WorkspaceMode` defaults to `FRONTEND_PREVIEW` on every new session (not persisted in `localStorage`). `DEMO_FIXTURES` requires explicit user activation and displays a persistent banner across the shell. `LIVE_BACKEND` is reserved for verified backend connectivity and never auto-switches to demonstration mode.
4. **Population Integrity**: Correction-cohort accuracy and held-out transfer accuracy are modeled and displayed as separate populations with distinct denominators.
5. **Offline / Standalone Ready**: Fonts are locally bundled with `@fontsource/*`. No external CDN fonts, cloud databases, auth services, or API keys are required.
6. **Backend Independence**: Charts and panels consume typed props supplied through `CommandCenterRepository` (`src/services/commandCenterRepository.ts`), keeping presentation components decoupled from backend implementation.

## Directory Structure

```text
src/
  app/                # AppShell (includes Demo banner), router, navigation registry
  components/
    layout/           # Sidebar, TopHeader, Footer, GlobalSearchDialog, SystemInfoDialog
    ui/               # Reusable accessible design system primitives (incl. DataStateNotice)
  features/
    command-center/
      CommandCenterPage.tsx
      components/
        ResearchPipeline.tsx
        CommandCenterMetricCard.tsx
        FailureDistributionPanel.tsx
        VerdictPerformancePanel.tsx
        AdaptiveDiscoveryPanel.tsx
        CorrectionTransferPanel.tsx
        RecentFailuresPanel.tsx
        FormalReasoningSpotlight.tsx
        SystemReadinessPanel.tsx
    failure-explorer/
      FailureExplorerPage.tsx
      components/
        FailureSummaryMetrics.tsx
        FailureRecordsTable.tsx
        FailureDetailInspector.tsx
    proof-inspector/
      ProofInspectorPage.tsx
    shared/evidence/
      VerdictComparisonCard.tsx
      SatisfiabilityMatrix.tsx
      WitnessViewer.tsx
      ContradictionInspector.tsx
      RuleEvaluationTree.tsx
      RawEvidenceTabs.tsx
      EvidenceTimeline.tsx
      ReproducibilityManifestPanel.tsx
      EvidenceExportDialog.tsx
    policy-studio/
      PolicyStudioPage.tsx
      components/
        PolicyLibraryPanel.tsx
        PolicyMetadataEditor.tsx
        FieldSchemaEditor.tsx
        ExpressionTreeView.tsx
        ExpressionBuilder.tsx
        ApplicantFactEditor.tsx
        NaturalLanguagePreview.tsx
        PolicyInspectorPanel.tsx
        ImportPolicyDialog.tsx
    stress-test/
      StressTestLabPage.tsx
      components/
        ExperimentIdentitySection.tsx
        PolicySelectionSection.tsx
        ModelConfigSection.tsx
        StrategyAndDatasetSection.tsx
        MutationCategoriesSection.tsx
        BudgetControllerSection.tsx
        PromptInspectorSection.tsx
        ConfigSummarySidebar.tsx
        ExecutionMonitorPanel.tsx
        CaseQueuePanel.tsx
        EventLogPanel.tsx
        LoadExportDialogs.tsx
    adaptive-arena/
      AdaptiveArenaPage.tsx
      components/
        MatchedBudgetPanel.tsx
        AdaptiveMetricsRow.tsx
        CumulativeDiscoveryChart.tsx
        CategoryEffectivenessPanel.tsx
        AdaptiveDecisionHistory.tsx
        AdaptiveExportDialog.tsx
    failure-minimizer/
      FailureMinimizerPage.tsx
      components/
        MinimizerConfigPanel.tsx
        MinimizationSummaryMetrics.tsx
        FactDiffViewer.tsx
        ReductionTracePanel.tsx
        MinimizerExportDialog.tsx
    correction-lab/
      CorrectionLabPage.tsx
      components/
        CorrectionMetricsRow.tsx
        CorrectionRateChart.tsx
        GuidanceComposerPanel.tsx
        CorrectionCaseComparison.tsx
        CorrectionAttemptHistory.tsx
        CorrectionExportDialog.tsx
    transfer-analysis/
      TransferAnalysisPage.tsx
      components/
        TransferMetricsRow.tsx
        TransferAccuracyChart.tsx
        PairedOutcomeMatrix.tsx
        TransferCategoryPanel.tsx
        TransferRegressionsPanel.tsx
        LeakageAndStatsPanel.tsx
        TransferExportDialog.tsx
    fairness-auditor/
      FairnessAuditorPage.tsx
      components/
        FairnessMetricsRow.tsx
        FairnessAuditConfigPanel.tsx
        GroupOutcomesChart.tsx
        AttributeFlipChart.tsx
        CounterfactualPairsTable.tsx
        PairDetailInspector.tsx
        FairnessExportDialog.tsx
    experiment-registry/
      ExperimentRegistryPage.tsx
      components/
        RegistryMetricsRow.tsx
        RegistryTable.tsx
        RegistryDetailInspector.tsx
        RegistryExportDialog.tsx
    system-settings/
      SystemSettingsPage.tsx
      components/
        ExecutionDefaultsCard.tsx
        LocalDataManagementCard.tsx
        SystemDiagnosticsPanel.tsx
    ...               # Shared/NotFound/PlannedModuleView
  fixtures/
    scholarshipSchema.ts   # Isolated schema/pipeline reference specs
    commandCenterDemo.ts   # Isolated deterministic F1 demo fixtures & handcrafted spotlight
    policyTemplates.ts     # Immutable synthetic F2 templates & handcrafted reference cases A–D
    experimentDemo.ts      # Isolated F3 DEMO_FIXTURE runs & default draft factory
    evidenceDemo.ts           # Isolated F4 DEMO_FIXTURE evidence records & handcrafted proof example
    adaptiveDemo.ts           # Isolated F5 DEMO_FIXTURE adaptive comparisons & minimizations
    correctionTransferDemo.ts # Isolated F6 DEMO_FIXTURE correction & transfer runs
    fairnessDemo.ts           # Isolated F7 synthetic counterfactual fairness fixtures
    registryDemo.ts           # Isolated F8 synthetic Experiment Registry fixtures
  hooks/              # useLocalStorage, useEscapeKey, useFocusTrap, useMediaQuery
  services/
    adaptiveRepository.ts           # Mediates F5 adaptive comparisons & minimizer case resolution
    apiClient.ts                    # Hardened FaultLineApiClient + validated FastAPI endpoints
    apiValidation.ts                # Zero-dependency runtime response validators & error parser
    commandCenterRepository.ts      # Mediates Frontend Preview, Demo Fixtures, Live Backend
    correctionTransferRepository.ts # Mediates F6 Correction Lab & Transfer Analysis
    evidenceRepository.ts           # Mediates F4 evidence loading & strict case ID resolution
    fairnessRepository.ts           # Mediates F7 Fairness Auditor loading
    registryRepository.ts           # Mediates F8 Experiment Registry loading
  state/
    AppStateContext.tsx         # Preferences (persisted), workspace mode (session-only), CC state
  tests/
    foundation.test.ts          # 5 F0 tests
    commandCenter.test.ts       # 9 F1 tests
    policyStudio.test.ts        # 12 F2 tests
    stressTestLab.test.ts       # 15 F3 tests
    evidenceProof.test.ts       # 14 F4 tests
    adaptiveMinimizer.test.ts   # 10 F5 tests
    correctionTransfer.test.ts  # 11 F6 tests
    fairnessAuditor.test.ts     # 10 F7 tests
    registrySettings.test.ts    # 11 F8 tests
    apiIntegration.test.ts      # 11 F9 resilience & provenance tests
    qaAudit.test.ts             # 7 F10 QA regression tests
    f11Stabilization.test.ts    # 9 F11 packaging, lazy-route & secrets-audit tests
tests/
  browser/
    frontend-qa.spec.ts       # 15 Playwright Chromium QA tests
docs/qa-screenshots/        # 36 screenshots (desktop, tablet, mobile)
  tokens/             # Typed design tokens mirroring CSS variables
  types/
    adaptive.ts                 # F5 matched-budget comparisons & failure minimization contracts
    correctionTransfer.ts       # F6 correction cohorts, disclosure checks & held-out transfer
    domain.ts                   # Core enums, navigation, API result envelopes
    commandCenter.ts            # F1 metrics, distributions, cohorts, failures, capabilities
    fairness.ts                 # F7 counterfactual fairness audit contracts
    policy.ts                   # F2 versioned policy AST, facts, validation, API contracts
    experiment.ts               # F3 experiment config, lifecycle, budgets, monitor, API contracts
    evidence.ts                 # F4 failure evidence, dual-query matrix, witnesses, manifest
    registrySettings.ts         # F8 registry records, execution defaults & export envelopes
  utils/
    adaptiveAnalysis.ts         # 8-criterion matched-budget validator & decision history filter
    cn.ts
    verdicts.ts
    commandCenterMetrics.ts     # Pure rate/delta math, formatting, validation, table filtering
    correctionAnalysis.ts       # Disclosure screening, draft validation, denominator-safe rates
    evidenceTaxonomy.ts         # 11 reasoning failures vs 8 execution outcomes
    proofSemantics.ts           # SAT/UNSAT matrix, witness diff, filtering, completeness
    evidenceExport.ts           # Safe JSON export with credential stripping & demo prefix
    f5Export.ts                 # Safe JSON exports for Adaptive Arena & Failure Minimizer
    f6Export.ts                 # Safe JSON exports for Correction Lab & Transfer Analysis
    f7Export.ts                 # Safe JSON export for Fairness Auditor
    f8Export.ts                 # Credential-free JSON exports for Registry & Settings
    fairnessAnalysis.ts         # Fact equivalence, pair classification, flip rates & disparities
    registryAnalysis.ts         # Draft mapping, filtering, defaults validation & storage probe
    minimizerAnalysis.ts        # Reduction catalogs, ratios, and draft config validation
    transferAnalysis.ts         # Paired matrix reconciliation, delta direction & leakage summary
    experimentBudget.ts         # Weight normalization & retry-aware budget ceilings
    experimentCatalog.ts        # Providers, strategies, 14 mutations & compatibility checks
    experimentDraftStorage.ts   # Browser-local draft storage excluding demo/secrets
    experimentLifecycle.ts      # Typed 9-state lifecycle transition rules
    experimentPrompt.ts         # Deterministic prompt preview excluding ground truth
    experimentSerialization.ts  # Safe JSON import/export rejecting credentials/prototype keys
    experimentValidation.ts     # Config validation & honest execution readiness checks
    policyAst.ts                # Pure AST helpers & BigInt exact decimal comparison
    policyValidation.ts         # Deterministic structural validator (not Z3 verification)
    policyRenderer.ts           # Deterministic AST-to-prose renderer
    policySerialization.ts      # Safe JSON import/export (256 KiB cap, prototype guards)
    policyDraftStorage.ts       # Browser-local draft storage with immutable template guard
docs/
  STATE.md
  FRONTEND_ARCHITECTURE.md
  POLICY_SCHEMA.md
  EXPERIMENT_SCHEMA.md
  EVIDENCE_SCHEMA.md
  ADAPTIVE_MINIMIZER_SCHEMA.md
  CORRECTION_TRANSFER_SCHEMA.md
  FAIRNESS_SCHEMA.md
  REGISTRY_SETTINGS_SCHEMA.md
  API_CONTRACT.md
DEVELOPMENT_LOG.md
```

## Provisional FastAPI Contracts (`src/services/apiClient.ts`)

| Method | Path | Response Contract | Status |
| --- | --- | --- | --- |
| `GET` | `/health` | `BackendHealthResponse` | Provisional |
| `GET` | `/experiments` | `ExperimentMetadata[]` | Provisional |
| `GET` | `/command-center/summary?experiment_id={id}` | `CommandCenterSummary` | Provisional |
| `GET` | `/policies` | `PolicyDocument[]` | Provisional |
| `GET` | `/policies/{policy_id}` | `PolicyDocument` | Provisional |
| `POST` | `/policies/validate` | `ValidationReport` | Provisional |
| `POST` | `/oracle/verify` | `OracleVerifyResponse` | Provisional |
| `GET` | `/providers` | `ProviderDescriptor[]` | Provisional |
| `GET` | `/providers/{provider_id}/models` | `ProviderModelDescriptor[]` | Provisional |
| `POST` | `/experiments/validate` | `RemoteExperimentValidationResponse` | Provisional |
| `POST` | `/experiments` | `ExperimentCreateResponse` | Provisional |
| `GET` | `/experiments/{experiment_id}` | `ExecutionMonitorSnapshot` | Provisional |
| `GET` | `/experiments/{experiment_id}/events` | `ExperimentEventRecord[]` | Provisional |
| `GET` | `/experiments/{experiment_id}/cases` | `ExperimentCaseRecord[]` | Provisional |
| `POST` | `/experiments/{experiment_id}/cancel` | `ExperimentLifecycleActionResponse` | Provisional |
| `POST` | `/experiments/{experiment_id}/pause` | `ExperimentLifecycleActionResponse` | Provisional |
| `POST` | `/experiments/{experiment_id}/resume` | `ExperimentLifecycleActionResponse` | Provisional |
| `GET` | `/failures` | `FailureEvidenceRecord[]` | Provisional |
| `GET` | `/failures/{case_id}` | `FailureEvidenceRecord` | Provisional |
| `GET` | `/cases/{case_id}` | `FailureEvidenceRecord` | Provisional |
| `GET` | `/cases/{case_id}/evidence` | `FailureEvidenceRecord` | Provisional |
| `GET` | `/cases/{case_id}/verification` | `FormalVerificationEvidence` | Provisional |
| `GET` | `/cases/{case_id}/export` | `EvidenceExportEnvelope` | Provisional |
| `GET` | `/adaptive/comparisons` | `AdaptiveComparisonRecord[]` | Provisional |
| `GET` | `/adaptive/comparisons/{comparison_id}` | `AdaptiveComparisonRecord` | Provisional |
| `GET` | `/adaptive/comparisons/{comparison_id}/decisions` | `AdaptiveDecisionEvent[]` | Provisional |
| `GET` | `/adaptive/comparisons/{comparison_id}/export` | `AdaptiveArenaExportEnvelope` | Provisional |
| `GET` | `/minimizer/runs` | `FailureMinimizationRecord[]` | Provisional |
| `GET` | `/minimizer/runs/{case_id}` | `FailureMinimizationRecord` | Provisional |
| `POST` | `/minimizer/runs` | `FailureMinimizationRecord` | Provisional |
| `GET` | `/minimizer/runs/{case_id}/export` | `MinimizerExportEnvelope` | Provisional |
| `GET` | `/correction/runs` | `CorrectionRunRecord[]` | Provisional |
| `GET` | `/correction/runs/{run_id}` | `CorrectionRunRecord` | Provisional |
| `POST` | `/correction/runs` | `CorrectionRunRecord` | Provisional |
| `GET` | `/correction/runs/{run_id}/export` | `CorrectionLabExportEnvelope` | Provisional |
| `GET` | `/transfer/runs` | `TransferRunRecord[]` | Provisional |
| `GET` | `/transfer/runs/{run_id}` | `TransferRunRecord` | Provisional |
| `GET` | `/transfer/runs/{run_id}/export` | `TransferAnalysisExportEnvelope` | Provisional |
| `POST` | `/transfer/runs/{run_id}/leakage-check` | `LeakageCheckItem[]` | Provisional |
| `GET` | `/fairness/audits` | `FairnessAuditRunRecord[]` | Provisional |
| `GET` | `/fairness/audits/{audit_id}` | `FairnessAuditRunRecord` | Provisional |
| `POST` | `/fairness/audits` | `FairnessAuditRunRecord` | Provisional |
| `GET` | `/fairness/audits/{audit_id}/export` | `FairnessExportEnvelope` | Provisional |
| `GET` | `/registry/experiments` | `RegistryExperimentRecord[]` | Provisional |
| `GET` | `/registry/experiments/{experiment_id}` | `RegistryExperimentRecord` | Provisional |
| `GET` | `/registry/experiments/{experiment_id}/export` | `RegistryExportEnvelope` | Provisional |

## Routing and Packaging

- All module routes load with `React.lazy` in `src/app/router.tsx`. `AppShell` wraps the `Outlet` in `Suspense` with a `LoadingState` fallback so the shell stays visible during route loading.
- npm is the only supported package manager. `package-lock.json` is committed and `npm ci` works without `--legacy-peer-deps`.
- Required Node.js version: `^20.19.0 || >=22.12.0`.

## Verification Strategy

- TypeScript strict compilation: `npm run lint` (`tsc --noEmit`)
- Production bundle build: `npm run build` (`vite build`)
- Automated unit tests: `npm test` (`node --import tsx --test src/tests`)
- Browser QA tests: `npm run test:browser` (Playwright Chromium; install once with `npx playwright install chromium`)
- Documentation validation: `python scripts/check_docs.py`
