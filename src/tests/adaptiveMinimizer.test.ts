import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEMO_ADAPTIVE_COMPARISONS,
  DEMO_MINIMIZATION_RECORDS,
} from '../fixtures/adaptiveDemo.ts';
import { DEMO_EVIDENCE_RECORDS } from '../fixtures/evidenceDemo.ts';
import {
  loadAdaptiveComparisons,
  resolveMinimizationByCaseId,
} from '../services/adaptiveRepository.ts';
import { createApiClient } from '../services/apiClient.ts';
import { DataProvenance, WorkspaceMode } from '../types/domain.ts';
import {
  AdaptiveComparisonRecord,
  FailureMinimizationRecord,
} from '../types/adaptive.ts';
import {
  computeAdaptiveArenaMetrics,
  filterDecisionHistory,
  validateMatchedBudgetComparison,
} from '../utils/adaptiveAnalysis.ts';
import {
  getAdaptiveExportFilename,
  getMinimizerExportFilename,
  serializeAdaptiveExport,
  serializeMinimizerExport,
} from '../utils/f5Export.ts';
import {
  computeMinimizationMetrics,
  validateMinimizerDraftConfig,
} from '../utils/minimizerAnalysis.ts';

describe('F5 Adaptive Arena & Failure Minimizer', () => {
  it('validates all 8 matched-budget criteria accurately and passes demo-cmp-alpha', () => {
    const alpha = DEMO_ADAPTIVE_COMPARISONS.find((r) => r.comparisonId === 'demo-cmp-alpha')!;
    const validation = validateMatchedBudgetComparison(alpha);
    assert.equal(validation.totalCount, 8);
    assert.equal(validation.matchedCount, 8);
    assert.equal(validation.isValidForComparison, true);
  });

  it('rejects mismatched budgets/retries/seeds and suppresses delta calculation', () => {
    const mismatched = DEMO_ADAPTIVE_COMPARISONS.find(
      (r) => r.comparisonId === 'demo-cmp-mismatched',
    )!;
    const validation = validateMatchedBudgetComparison(mismatched);
    assert.equal(validation.isValidForComparison, false);
    assert.ok(
      validation.checks.some((c) => c.id === 'target_call_budget' && c.status === 'mismatched'),
    );
    assert.ok(validation.checks.some((c) => c.id === 'retry_policy' && c.status === 'mismatched'));
    assert.ok(validation.checks.some((c) => c.id === 'seed_pairing' && c.status === 'mismatched'));

    const metrics = computeAdaptiveArenaMetrics(mismatched, validation);
    const delta = metrics.find((m) => m.id === 'signature_delta')!;
    assert.equal(delta.value, null);
    assert.equal(delta.provenance, DataProvenance.UNAVAILABLE);
  });

  it('reports zero delta honestly when adaptive ties random baseline', () => {
    const beta = DEMO_ADAPTIVE_COMPARISONS.find((r) => r.comparisonId === 'demo-cmp-beta')!;
    const validation = validateMatchedBudgetComparison(beta);
    assert.equal(validation.isValidForComparison, true);

    const metrics = computeAdaptiveArenaMetrics(beta, validation);
    const delta = metrics.find((m) => m.id === 'signature_delta')!;
    assert.equal(delta.value, 0);
    assert.equal(delta.provenance, DataProvenance.DEMO_FIXTURE);
  });

  it('filters adaptive decision history by category and search text', () => {
    const alpha = DEMO_ADAPTIVE_COMPARISONS.find((r) => r.comparisonId === 'demo-cmp-alpha')!;
    const onlyMissing = filterDecisionHistory(alpha.decisionHistory, 'missing_information', '');
    assert.equal(onlyMissing.length, 2);

    const byCase = filterDecisionHistory(alpha.decisionHistory, 'all', 'DEMO-A-041');
    assert.equal(byCase.length, 1);
    assert.equal(byCase[0]?.selectedCategory, 'contradictory_facts');
  });

  it('preserves DEMO_FIXTURE provenance and null formal verdicts in minimization records', () => {
    const evidenceIds = new Set(DEMO_EVIDENCE_RECORDS.map((r) => r.caseId));
    for (const rec of DEMO_MINIMIZATION_RECORDS) {
      assert.equal(rec.provenance, DataProvenance.DEMO_FIXTURE);
      assert.equal(rec.status, 'illustrative_only');
      assert.equal(rec.isMinimalProven, false);
      assert.equal(rec.originalFormalVerdict, null);
      assert.equal(rec.minimizedFormalVerdict, null);
      assert.ok(evidenceIds.has(rec.sourceCaseId));
    }
  });

  it('computes minimization fact and prompt reduction ratios accurately', () => {
    const rec = DEMO_MINIMIZATION_RECORDS.find((r) => r.sourceCaseId === 'DEMO-A-014')!;
    const metrics = computeMinimizationMetrics(rec);
    assert.equal(metrics.originalFactCount, 5);
    assert.equal(metrics.minimizedFactCount, 2);
    assert.equal(metrics.factReductionPercent, 60);
    assert.equal(metrics.removedCount, 3);
    assert.equal(metrics.retainedCount, 2);
    assert.equal(metrics.acceptedSteps, 2);
    assert.equal(metrics.revertedSteps, 1);
    assert.equal(metrics.promptReductionPercent, 57.6);
  });

  it('validates minimizer draft config budgets and required sourceCaseId', () => {
    assert.equal(
      validateMinimizerDraftConfig({
        sourceCaseId: 'DEMO-A-014',
        predicateId: 'false_certainty_preserved',
        strategyId: 'delta_debugging',
        maxTargetModelCalls: 40,
        maxSolverCalls: 80,
        solverTimeoutMs: 5000,
        preserveKnownConflicts: true,
      }).valid,
      true,
    );

    const invalid = validateMinimizerDraftConfig({
      sourceCaseId: '   ',
      predicateId: 'exact_verdict_mismatch',
      strategyId: 'greedy_fact_drop',
      maxTargetModelCalls: 0,
      maxSolverCalls: 2000,
      solverTimeoutMs: 50,
      preserveKnownConflicts: false,
    });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.length, 4);
  });

  it('enforces honest preview unavailability and strict case resolution without silent fallback', async () => {
    const previewAdaptive = await loadAdaptiveComparisons({
      workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
      apiBaseUrl: '',
    });
    assert.equal(previewAdaptive.status, 'unavailable');
    assert.equal(previewAdaptive.records.length, 0);

    const previewMin = await resolveMinimizationByCaseId({
      workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
      caseId: 'DEMO-A-014',
      apiBaseUrl: '',
    });
    assert.equal(previewMin.status, 'unavailable');
    assert.equal(previewMin.record, null);

    const missingMin = await resolveMinimizationByCaseId({
      workspaceMode: WorkspaceMode.DEMO_FIXTURES,
      caseId: 'NONEXISTENT-999',
      apiBaseUrl: '',
    });
    assert.equal(missingMin.status, 'not_found');
    assert.equal(missingMin.record, null);

    const foundMin = await resolveMinimizationByCaseId({
      workspaceMode: WorkspaceMode.DEMO_FIXTURES,
      caseId: 'DEMO-A-027',
      apiBaseUrl: '',
    });
    assert.equal(foundMin.status, 'found');
    assert.equal(foundMin.record?.sourceCaseId, 'DEMO-A-027');
  });

  it('exports safe JSON with demo- prefixes and recursive credential stripping for both F5 modules', () => {
    const adaptive = DEMO_ADAPTIVE_COMPARISONS[0]!;
    assert.equal(getAdaptiveExportFilename(adaptive), 'demo-demo-cmp-alpha.adaptive.json');
    const adaptiveWithSecret = {
      ...adaptive,
      apiKey: 'strip-me-adaptive',
    } as unknown as AdaptiveComparisonRecord;
    const adaptiveJson = serializeAdaptiveExport(adaptiveWithSecret, '2026-12-23T00:00:00.000Z');
    assert.equal(adaptiveJson.includes('strip-me-adaptive'), false);
    assert.equal(JSON.parse(adaptiveJson).isDemoFixture, true);

    const minRec = DEMO_MINIMIZATION_RECORDS[0]!;
    assert.equal(getMinimizerExportFilename(minRec), 'demo-min-demo-a-014.minimization.json');
    const minWithSecret = {
      ...minRec,
      bearerToken: 'strip-me-min',
    } as unknown as FailureMinimizationRecord;
    const minJson = serializeMinimizerExport(minWithSecret, '2026-12-23T00:00:00.000Z');
    assert.equal(minJson.includes('strip-me-min'), false);
    assert.equal(JSON.parse(minJson).isDemoFixture, true);
  });

  it('returns UNAVAILABLE for all 8 provisional F5 API endpoints when unconfigured', async () => {
    const client = createApiClient('');
    const results = await Promise.all([
      client.listAdaptiveComparisons(),
      client.getAdaptiveComparison('demo-cmp-alpha'),
      client.getAdaptiveDecisions('demo-cmp-alpha'),
      client.exportAdaptiveComparison('demo-cmp-alpha'),
      client.listMinimizationRuns(),
      client.getMinimizationRun('DEMO-A-014'),
      client.startMinimizationRun({
        sourceCaseId: 'DEMO-A-014',
        predicateId: 'false_certainty_preserved',
        strategyId: 'delta_debugging',
        maxTargetModelCalls: 20,
        maxSolverCalls: 40,
        solverTimeoutMs: 5000,
        preserveKnownConflicts: true,
      }),
      client.exportMinimizationRun('DEMO-A-014'),
    ]);

    for (const res of results) {
      assert.equal(res.ok, false);
      assert.equal(res.provenance, DataProvenance.UNAVAILABLE);
    }
  });
});
