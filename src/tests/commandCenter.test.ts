import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEMO_BANNER_TEXT,
  DEMO_COMMAND_CENTER_SUMMARIES,
  DEMO_EXPERIMENTS,
  HANDCRAFTED_REASONING_SPOTLIGHT,
} from '../fixtures/commandCenterDemo.ts';
import {
  buildSystemCapabilities,
  loadCommandCenterData,
} from '../services/commandCenterRepository.ts';
import {
  BackendConnectionStatus,
  DataProvenance,
  FormalVerdict,
  WorkspaceMode,
} from '../types/domain.ts';
import {
  computePercentagePointDelta,
  computeRatePercent,
  filterAndSortFailures,
  formatMetricValue,
  formatRatio,
  getMetricById,
  validateCommandCenterSummary,
} from '../utils/commandCenterMetrics.ts';

test('unavailable metrics render em dash while genuine zeros render numerically', () => {
  assert.equal(formatMetricValue(null, 1), '—');
  assert.equal(formatMetricValue(0, 0), '0');
  assert.equal(formatMetricValue(0, 1), '0.0');
  assert.equal(formatMetricValue(0, 1, true), '0.0');
  assert.equal(formatMetricValue(16.3, 1, true), '+16.3');
  assert.equal(formatMetricValue(-2.5, 1, true), '-2.5');
  assert.equal(formatRatio(null, 80), '—');
  assert.equal(formatRatio(0, 64), '0 / 64');
});

test('rate calculations reject zero or missing denominators', () => {
  assert.equal(computeRatePercent(null, 100), null);
  assert.equal(computeRatePercent(10, null), null);
  assert.equal(computeRatePercent(0, 0), null);
  assert.equal(computeRatePercent(0, 64, 1), 0);
  assert.equal(computeRatePercent(64, 232, 1), 27.6);
  assert.equal(computePercentagePointDelta(83.8, 67.5, 1), 16.3);
  assert.equal(computePercentagePointDelta(75.0, 75.0, 1), 0);
  assert.equal(computePercentagePointDelta(null, 67.5, 1), null);
});

test('all demonstration fixtures pass full arithmetic and denominator consistency checks', () => {
  assert.equal(DEMO_EXPERIMENTS.length, 2);

  for (const exp of DEMO_EXPERIMENTS) {
    assert.equal(exp.provenance, DataProvenance.DEMO_FIXTURE);
    const summary = DEMO_COMMAND_CENTER_SUMMARIES[exp.id];
    assert.ok(summary, `Missing summary for ${exp.id}`);
    assert.equal(summary.provenance, DataProvenance.DEMO_FIXTURE);
    assert.equal(summary.dataOriginNotice, DEMO_BANNER_TEXT);

    const validation = validateCommandCenterSummary(summary);
    assert.equal(
      validation.valid,
      true,
      `Validation failed for ${exp.id}: ${validation.errors.join('; ')}`,
    );

    // Ensure every metric carries explicit DEMO_FIXTURE provenance and non-empty definition.
    assert.equal(summary.metrics.length, 6);
    for (const metric of summary.metrics) {
      assert.equal(metric.provenance, DataProvenance.DEMO_FIXTURE);
      assert.equal(metric.experimentId, exp.id);
      assert.ok(metric.definition.length > 10);
    }

    // Ensure failure distribution explicitly marks non-exclusivity.
    assert.equal(summary.failureDistribution?.exclusive, false);
    assert.equal(summary.failureDistribution?.items.length, 10);
    assert.equal(summary.failureDistribution?.provenance, DataProvenance.DEMO_FIXTURE);

    // Ensure every recent failure record is labelled illustrative and not executed.
    assert.ok(summary.recentFailures.length > 0);
    for (const failure of summary.recentFailures) {
      assert.equal(failure.provenance, DataProvenance.DEMO_FIXTURE);
      assert.equal(failure.verificationLabel, 'Illustrative failure — not executed');
    }
  }

  // Verify genuine zero transfer delta on demo-exp-beta is preserved as 0 (not null).
  const betaSummary = DEMO_COMMAND_CENTER_SUMMARIES['demo-exp-beta'];
  assert.ok(betaSummary);
  assert.equal(getMetricById(betaSummary, 'transfer_improvement')?.value, 0);
});

test('validator rejects corrupted denominators and mismatched verdict totals', () => {
  const alpha = DEMO_COMMAND_CENTER_SUMMARIES['demo-exp-alpha'];
  assert.ok(alpha);
  const corrupted = {
    ...alpha,
    metrics: alpha.metrics.map((metric) =>
      metric.id === 'reasoning_break_rate' ? { ...metric, numerator: 999 } : metric,
    ),
  };
  const result = validateCommandCenterSummary(corrupted);
  assert.equal(result.valid, false);
  assert.ok(result.errors.length > 0);
});

test('correction and held-out transfer populations remain strictly separated', () => {
  const alpha = DEMO_COMMAND_CENTER_SUMMARIES['demo-exp-alpha'];
  assert.ok(alpha?.correctionTransfer);

  const { correctionCohort, heldOutTransfer } = alpha.correctionTransfer;
  assert.equal(correctionCohort.length, 3);
  assert.equal(heldOutTransfer.length, 2);
  for (const item of correctionCohort) {
    assert.equal(item.population, 'correction_cohort');
    assert.equal(item.totalCount, 64);
  }
  for (const item of heldOutTransfer) {
    assert.equal(item.population, 'held_out_transfer');
    assert.equal(item.totalCount, 80);
  }
});

test('repository keeps workspace modes strictly isolated and never auto-enables demo mode', async () => {
  const preview = await loadCommandCenterData({
    workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
    experimentId: null,
    apiBaseUrl: '',
  });
  assert.equal(preview.experiments.length, 0);
  assert.equal(preview.summary.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(preview.summary.failureDistribution, null);
  assert.equal(preview.summary.verdictPerformance, null);
  assert.equal(preview.summary.discoveryComparison, null);
  assert.equal(preview.summary.correctionTransfer, null);
  for (const metric of preview.summary.metrics) {
    assert.equal(metric.value, null);
    assert.equal(metric.provenance, DataProvenance.UNAVAILABLE);
  }

  const demo = await loadCommandCenterData({
    workspaceMode: WorkspaceMode.DEMO_FIXTURES,
    experimentId: 'demo-exp-alpha',
    apiBaseUrl: '',
  });
  assert.equal(demo.experiments.length, 2);
  assert.equal(demo.summary.provenance, DataProvenance.DEMO_FIXTURE);
  assert.equal(demo.summary.experiment?.id, 'demo-exp-alpha');

  // Calling LIVE_BACKEND without a configured endpoint returns UNAVAILABLE, never DEMO_FIXTURE.
  const liveUnconfigured = await loadCommandCenterData({
    workspaceMode: WorkspaceMode.LIVE_BACKEND,
    experimentId: null,
    apiBaseUrl: '',
  });
  assert.equal(liveUnconfigured.summary.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(liveUnconfigured.experiments.length, 0);
  assert.ok(liveUnconfigured.errorMessage);
});

test('system capabilities never claim live backend readiness when disconnected', () => {
  const caps = buildSystemCapabilities({
    backendStatus: BackendConnectionStatus.NOT_CONNECTED,
  });
  assert.equal(caps.length, 6);
  const byId = new Map(caps.map((item) => [item.id, item]));
  assert.equal(byId.get('frontend_runtime')?.status, 'available');
  assert.equal(byId.get('fastapi_backend')?.status, 'disconnected');
  assert.equal(byId.get('z3_engine')?.status, 'unverified');
  assert.equal(byId.get('model_provider')?.status, 'unverified');
  assert.equal(byId.get('experiment_storage')?.status, 'unavailable');
  assert.equal(byId.get('dataset_availability')?.status, 'unavailable');
});

test('recent failure filtering and sorting operate deterministically', () => {
  const alpha = DEMO_COMMAND_CENTER_SUMMARIES['demo-exp-alpha'];
  assert.ok(alpha);

  const byId = filterAndSortFailures(alpha.recentFailures, {
    search: '014',
    category: 'all',
    verdict: 'all',
    sortKey: 'caseId',
    sortDirection: 'asc',
  });
  assert.equal(byId.length, 1);
  assert.equal(byId[0]?.caseId, 'DEMO-A-014');

  const undeterminable = filterAndSortFailures(alpha.recentFailures, {
    search: '',
    category: 'all',
    verdict: FormalVerdict.UNDETERMINABLE,
    sortKey: 'caseId',
    sortDirection: 'desc',
  });
  assert.ok(undeterminable.length >= 2);
  assert.ok(undeterminable.every((row) => row.formalVerdict === FormalVerdict.UNDETERMINABLE));
  const ids = undeterminable.map((row) => row.caseId);
  assert.deepEqual(ids, [...ids].sort().reverse());

  const byCategory = filterAndSortFailures(alpha.recentFailures, {
    search: '',
    category: 'boundary_conditions',
    verdict: 'all',
    sortKey: 'caseId',
    sortDirection: 'asc',
  });
  assert.equal(byCategory.length, 1);
  assert.equal(byCategory[0]?.caseId, 'DEMO-A-027');
});

test('handcrafted reasoning spotlight matches required scholarship specification', () => {
  assert.equal(
    HANDCRAFTED_REASONING_SPOTLIGHT.bannerLabel,
    'Handcrafted reasoning example — no model or solver execution performed.',
  );
  assert.equal(HANDCRAFTED_REASONING_SPOTLIGHT.illustrativeModelAnswer, FormalVerdict.ELIGIBLE);
  assert.equal(
    HANDCRAFTED_REASONING_SPOTLIGHT.expectedFormalVerdict,
    FormalVerdict.UNDETERMINABLE,
  );
  assert.equal(HANDCRAFTED_REASONING_SPOTLIGHT.witnessA.satisfied, true);
  assert.equal(HANDCRAFTED_REASONING_SPOTLIGHT.witnessB.satisfied, false);
});
