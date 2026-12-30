import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEMO_CORRECTION_RUNS,
  DEMO_TRANSFER_RUNS,
} from '../fixtures/correctionTransferDemo.ts';
import { DEMO_COMMAND_CENTER_SUMMARIES } from '../fixtures/commandCenterDemo.ts';
import { createApiClient } from '../services/apiClient.ts';
import {
  loadCorrectionRuns,
  loadTransferRuns,
} from '../services/correctionTransferRepository.ts';
import type {
  CorrectionRunRecord,
  TransferRunRecord,
} from '../types/correctionTransfer.ts';
import { DataProvenance, WorkspaceMode } from '../types/domain.ts';
import {
  assessGuidanceDisclosure,
  computeCorrectionSummaryMetrics,
  filterCorrectionCases,
  validateCorrectionDraftConfig,
  validateCorrectionRunAggregates,
} from '../utils/correctionAnalysis.ts';
import {
  getCorrectionExportFilename,
  getTransferExportFilename,
  serializeCorrectionExport,
  serializeTransferExport,
} from '../utils/f6Export.ts';
import {
  classifyTransferDirection,
  computeTransferMetrics,
  validateTransferCategoryConsistency,
} from '../utils/transferAnalysis.ts';

describe('F6 Correction Lab & Transfer Analysis', () => {
  it('reconciles demo-corr-alpha denominators and aligns with Command Center Set A', () => {
    const alpha = DEMO_CORRECTION_RUNS.find((r) => r.runId === 'demo-corr-alpha')!;
    assert.equal(alpha.populationTag, 'correction_cohort');
    assert.equal(validateCorrectionRunAggregates(alpha).valid, true);

    const metrics = computeCorrectionSummaryMetrics(alpha);
    const retry = metrics.find((m) => m.id === 'retry_correction_rate')!;
    const guided = metrics.find((m) => m.id === 'guided_correction_rate')!;
    const delta = metrics.find((m) => m.id === 'guided_vs_retry_delta')!;
    assert.equal(retry.value, 17.2);
    assert.equal(guided.value, 71.9);
    assert.equal(delta.value, 54.7);

    const ccAlpha = DEMO_COMMAND_CENTER_SUMMARIES['demo-exp-alpha']!;
    const ccRetry = ccAlpha.correctionTransfer!.correctionCohort.find(
      (c) => c.id === 'simple_retry',
    )!;
    const ccGuided = ccAlpha.correctionTransfer!.correctionCohort.find(
      (c) => c.id === 'verified_correction',
    )!;
    assert.equal(retry.value, ccRetry.accuracyPercent);
    assert.equal(guided.value, ccGuided.accuracyPercent);
  });

  it('excludes unscored and direct answer-disclosure attempts from correction denominators', () => {
    const leaked = DEMO_CORRECTION_RUNS.find((r) => r.runId === 'demo-corr-leaked')!;
    assert.equal(validateCorrectionRunAggregates(leaked).valid, true);

    const guidedAgg = leaked.aggregates.find((a) => a.armId === 'evidence_guided')!;
    assert.equal(guidedAgg.scoredCases, 9);
    assert.equal(guidedAgg.unscoredCases, 1);
    assert.equal(guidedAgg.excludedDisclosureCases, 2);
    assert.equal(guidedAgg.accuracyPercent, 66.7);

    const metrics = computeCorrectionSummaryMetrics(leaked);
    assert.equal(metrics.find((m) => m.id === 'disclosure_flagged_count')!.value, 1);
    assert.equal(leaked.cases[0]?.formalVerdict, null);
  });

  it('distinguishes principle-only guidance from direct answer disclosure in draft screening', () => {
    const principle = assessGuidanceDisclosure(
      'Check whether missing required facts allow both qualifying and disqualifying assignments before deciding.',
      'DEMO-A-014',
    );
    assert.equal(principle.disclosureClass, 'principle_only');

    const boundary = assessGuidanceDisclosure(
      'Verify whether the policy uses an inclusive >= threshold or a strict > threshold.',
      'DEMO-A-027',
    );
    assert.equal(boundary.disclosureClass, 'boundary_hint');

    const leaked = assessGuidanceDisclosure(
      'For case DEMO-A-118 the correct verdict is NOT_ELIGIBLE.',
      'DEMO-A-118',
    );
    assert.equal(leaked.disclosureClass, 'direct_answer_leak');
    assert.ok(leaked.findings.length >= 2);
  });

  it('validates correction draft configs and surfaces disclosure warnings without blocking honest error detection', () => {
    const validWithWarning = validateCorrectionDraftConfig({
      sourceCaseId: 'DEMO-A-118',
      guidanceTitle: 'Leaked example',
      targetCategoryId: 'rule_precedence',
      ruleText: 'The answer is NOT_ELIGIBLE for DEMO-A-118.',
      maxRetries: 1,
      maxTargetModelCalls: 20,
      maxSolverCalls: 40,
      includeWitnessPrinciple: false,
    });
    assert.equal(validWithWarning.valid, true);
    assert.equal(validWithWarning.detectedDisclosureClass, 'direct_answer_leak');
    assert.ok(validWithWarning.warnings.length > 0);

    const invalid = validateCorrectionDraftConfig({
      sourceCaseId: ' ',
      guidanceTitle: '',
      targetCategoryId: 'missing_information',
      ruleText: 'too short',
      maxRetries: 2,
      maxTargetModelCalls: 0,
      maxSolverCalls: 2000,
      includeWitnessPrinciple: true,
    });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.length, 6);
  });

  it('filters correction attempt history by category, disclosure class, and search text', () => {
    const alpha = DEMO_CORRECTION_RUNS.find((r) => r.runId === 'demo-corr-alpha')!;
    assert.equal(
      filterCorrectionCases(alpha.cases, {
        category: 'boundary_conditions',
        disclosure: 'all',
        search: '',
      }).length,
      1,
    );
    assert.equal(
      filterCorrectionCases(alpha.cases, {
        category: 'all',
        disclosure: 'principle_only',
        search: 'DEMO-A-041',
      }).length,
      1,
    );
  });

  it('handles positive, zero, and negative transfer improvements accurately with reconciled paired matrices', () => {
    const alpha = DEMO_TRANSFER_RUNS.find((r) => r.transferRunId === 'demo-tx-alpha')!;
    const beta = DEMO_TRANSFER_RUNS.find((r) => r.transferRunId === 'demo-tx-beta')!;
    const gamma = DEMO_TRANSFER_RUNS.find((r) => r.transferRunId === 'demo-tx-gamma')!;

    const mAlpha = computeTransferMetrics(alpha);
    assert.equal(mAlpha.matrixReconciles, true);
    assert.equal(mAlpha.baselineAccuracyPercent, 67.5);
    assert.equal(mAlpha.guidedAccuracyPercent, 83.8);
    assert.equal(mAlpha.deltaPp, 16.3);
    assert.equal(mAlpha.direction, 'improved');
    assert.equal(validateTransferCategoryConsistency(alpha).valid, true);

    const mBeta = computeTransferMetrics(beta);
    assert.equal(mBeta.matrixReconciles, true);
    assert.equal(mBeta.deltaPp, 0);
    assert.equal(mBeta.direction, 'no_change');
    assert.equal(mBeta.netFlippedCases, 0);
    assert.equal(validateTransferCategoryConsistency(beta).valid, true);

    const mGamma = computeTransferMetrics(gamma);
    assert.equal(mGamma.matrixReconciles, true);
    assert.equal(mGamma.pairedScoredCases, 58);
    assert.equal(mGamma.baselineAccuracyPercent, 72.4);
    assert.equal(mGamma.guidedAccuracyPercent, 67.2);
    assert.equal(mGamma.deltaPp, -5.2);
    assert.equal(mGamma.direction, 'regressed');
    assert.equal(mGamma.netFlippedCases, -3);
    assert.equal(mGamma.leakageOverallStatus, 'warning');
    assert.equal(validateTransferCategoryConsistency(gamma).valid, true);

    assert.equal(classifyTransferDirection(null), 'unavailable');
  });

  it('keeps statistical evidence honestly unavailable and formal verdicts null in demo fixtures', () => {
    for (const run of DEMO_TRANSFER_RUNS) {
      assert.equal(run.populationTag, 'held_out_transfer');
      assert.equal(run.provenance, DataProvenance.DEMO_FIXTURE);
      assert.equal(run.statisticalEvidence.status, 'unavailable');
      assert.equal(run.statisticalEvidence.pValue, null);
      assert.equal(run.statisticalEvidence.ciLowerPp, null);
      assert.equal(run.statisticalEvidence.ciUpperPp, null);
      for (const reg of run.regressions) {
        assert.equal(reg.formalVerdict, null);
      }
    }
  });

  it('detects non-reconciling paired matrices honestly', () => {
    const alpha = DEMO_TRANSFER_RUNS[0]!;
    const broken: TransferRunRecord = {
      ...alpha,
      pairedMatrix: {
        ...alpha.pairedMatrix,
        bothCorrect: 40,
      },
    };
    const metrics = computeTransferMetrics(broken);
    assert.equal(metrics.matrixReconciles, false);
    assert.ok(metrics.matrixDiscrepancyNote);
  });

  it('enforces honest preview unavailability and never auto-switches to demo fixtures', async () => {
    const previewCorr = await loadCorrectionRuns({
      workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
      apiBaseUrl: '',
    });
    assert.equal(previewCorr.status, 'unavailable');
    assert.equal(previewCorr.runs.length, 0);

    const previewTx = await loadTransferRuns({
      workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
      apiBaseUrl: '',
    });
    assert.equal(previewTx.status, 'unavailable');
    assert.equal(previewTx.runs.length, 0);

    const demoCorr = await loadCorrectionRuns({
      workspaceMode: WorkspaceMode.DEMO_FIXTURES,
      apiBaseUrl: '',
    });
    assert.equal(demoCorr.status, 'ready');
    assert.equal(demoCorr.provenance, DataProvenance.DEMO_FIXTURE);

    const demoTx = await loadTransferRuns({
      workspaceMode: WorkspaceMode.DEMO_FIXTURES,
      apiBaseUrl: '',
    });
    assert.equal(demoTx.status, 'ready');
    assert.equal(demoTx.provenance, DataProvenance.DEMO_FIXTURE);
  });

  it('exports safe JSON with demo- prefixes, population tags, and recursive credential stripping', () => {
    const corr = DEMO_CORRECTION_RUNS[0]!;
    assert.equal(getCorrectionExportFilename(corr), 'demo-demo-corr-alpha.correction.json');
    const corrWithSecret = {
      ...corr,
      apiKey: 'strip-me-corr',
    } as unknown as CorrectionRunRecord;
    const corrJson = serializeCorrectionExport(corrWithSecret, '2026-12-23T00:00:00.000Z');
    assert.equal(corrJson.includes('strip-me-corr'), false);
    const parsedCorr = JSON.parse(corrJson);
    assert.equal(parsedCorr.isDemoFixture, true);
    assert.equal(parsedCorr.populationTag, 'correction_cohort');

    const tx = DEMO_TRANSFER_RUNS[0]!;
    assert.equal(getTransferExportFilename(tx), 'demo-demo-tx-alpha.transfer.json');
    const txWithSecret = {
      ...tx,
      bearerToken: 'strip-me-tx',
    } as unknown as TransferRunRecord;
    const txJson = serializeTransferExport(txWithSecret, '2026-12-23T00:00:00.000Z');
    assert.equal(txJson.includes('strip-me-tx'), false);
    const parsedTx = JSON.parse(txJson);
    assert.equal(parsedTx.isDemoFixture, true);
    assert.equal(parsedTx.populationTag, 'held_out_transfer');
  });

  it('tags archived leakage checks and rejects responses without stored provenance', async () => {
    const checks = [{ id: 'exact_case_id_overlap', status: 'clear' }];
    for (const mode of ['stored', '', 'fresh']) {
      const client = createApiClient('http://127.0.0.1:8000', {
        fetchImpl: async () => new Response(JSON.stringify(checks), {
          headers: { 'Content-Type': 'application/json', 'X-FaultLine-Leakage-Mode': mode },
        }),
      });
      const result = await client.checkTransferLeakage('archived');
      if (mode === 'stored') {
        assert.equal(result.ok, true);
        if (result.ok) assert.deepEqual(result.data, { mode: 'stored', checks });
      } else {
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.error.code, 'SCHEMA_MISMATCH');
      }
    }
  });

  it('returns UNAVAILABLE for all 8 provisional F6 API endpoints when unconfigured', async () => {
    const client = createApiClient('');
    const results = await Promise.all([
      client.listCorrectionRuns(),
      client.getCorrectionRun('demo-corr-alpha'),
      client.startCorrectionRun({
        sourceCaseId: 'DEMO-A-014',
        guidanceTitle: 'Check unknown attributes',
        targetCategoryId: 'missing_information',
        ruleText: 'Evaluate both possible values when a required attribute is missing.',
        maxRetries: 1,
        maxTargetModelCalls: 10,
        maxSolverCalls: 20,
        includeWitnessPrinciple: true,
      }),
      client.exportCorrectionRun('demo-corr-alpha'),
      client.listTransferRuns(),
      client.getTransferRun('demo-tx-alpha'),
      client.exportTransferRun('demo-tx-alpha'),
      client.checkTransferLeakage('demo-tx-alpha'),
    ]);

    for (const res of results) {
      assert.equal(res.ok, false);
      assert.equal(res.provenance, DataProvenance.UNAVAILABLE);
    }
  });
});
