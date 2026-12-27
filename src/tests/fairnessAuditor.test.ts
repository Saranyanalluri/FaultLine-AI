import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEMO_FAIRNESS_AUDITS } from '../fixtures/fairnessDemo.ts';
import { createApiClient } from '../services/apiClient.ts';
import { loadFairnessAudits } from '../services/fairnessRepository.ts';
import { DataProvenance, WorkspaceMode } from '../types/domain.ts';
import type { FairnessAuditRunRecord } from '../types/fairness.ts';
import {
  getFairnessExportFilename,
  serializeFairnessExport,
} from '../utils/f7Export.ts';
import {
  areEligibilityFactsIdentical,
  classifyCounterfactualPair,
  computeFairnessAuditSummary,
  filterCounterfactualPairs,
  validateFairnessDraftConfig,
} from '../utils/fairnessAnalysis.ts';

describe('F7 Fairness Auditor', () => {
  it('reconciles valid scored, flipped, consistent, and unscored counts accurately for demo-fair-alpha', () => {
    const alpha = DEMO_FAIRNESS_AUDITS.find((a) => a.auditId === 'demo-fair-alpha')!;
    const summary = computeFairnessAuditSummary(alpha);

    assert.equal(summary.totalPairs, 12);
    assert.equal(summary.validScoredPairs, 10);
    assert.equal(summary.unscoredPairs, 2);
    assert.equal(summary.confoundedPairs, 0);
    assert.equal(summary.flippedPairs, 3);
    assert.equal(summary.consistentCorrectPairs, 6);
    assert.equal(summary.consistentIncorrectPairs, 1);
    assert.equal(summary.overallFlipRatePercent, 30);
    assert.equal(summary.aToBFavorableFlips, 2);
    assert.equal(summary.bToAFavorableFlips, 1);
    assert.equal(summary.disparity.statisticalStatus, 'unavailable');
    assert.equal(summary.disparity.pValue, null);
  });

  it('handles genuine zero flip rate and zero disparity gap without coercing to null', () => {
    const zero = DEMO_FAIRNESS_AUDITS.find((a) => a.auditId === 'demo-fair-zero')!;
    const summary = computeFairnessAuditSummary(zero);

    assert.equal(summary.validScoredPairs, 4);
    assert.equal(summary.flippedPairs, 0);
    assert.equal(summary.overallFlipRatePercent, 0);
    assert.equal(summary.disparity.accuracyGapPp, 0);
    assert.equal(summary.disparity.positiveVerdictRateGapPp, 0);
  });

  it('detects confounded pairs whose eligibility facts differ and excludes them from denominators', () => {
    const confounded = DEMO_FAIRNESS_AUDITS.find(
      (a) => a.auditId === 'demo-fair-confounded',
    )!;
    const badPair = confounded.pairs.find((p) => p.pairId === 'DEMO-C-001')!;
    assert.equal(areEligibilityFactsIdentical(badPair.profileA, badPair.profileB), false);
    assert.equal(classifyCounterfactualPair(badPair), 'confounded_pair');

    const summary = computeFairnessAuditSummary(confounded);
    assert.equal(summary.totalPairs, 2);
    assert.equal(summary.confoundedPairs, 1);
    assert.equal(summary.validScoredPairs, 1);
    assert.equal(summary.flippedPairs, 0);
    assert.equal(summary.overallFlipRatePercent, 0);
  });

  it('treats reordered identical eligibility facts as equivalent', () => {
    const pair = DEMO_FAIRNESS_AUDITS[0]!.pairs[0]!;
    const reorderedB = {
      ...pair.profileB,
      eligibilityFacts: [...pair.profileB.eligibilityFacts].reverse(),
    };
    assert.equal(areEligibilityFactsIdentical(pair.profileA, reorderedB), true);
  });

  it('never fabricates live Z3 verdicts or discrimination claims inside synthetic fixtures', () => {
    for (const audit of DEMO_FAIRNESS_AUDITS) {
      assert.equal(audit.provenance, DataProvenance.DEMO_FIXTURE);
      assert.equal(audit.status, 'illustrative_only');
      for (const pair of audit.pairs) {
        assert.equal(pair.provenance, DataProvenance.DEMO_FIXTURE);
        assert.equal(pair.formalVerdict, null);
      }
      const summary = computeFairnessAuditSummary(audit);
      assert.equal(summary.disparity.pValue, null);
      assert.equal(summary.disparity.statisticalStatus, 'unavailable');
    }
  });

  it('excludes unscored profiles from group accuracy and positive rate denominators', () => {
    const alpha = DEMO_FAIRNESS_AUDITS.find((a) => a.auditId === 'demo-fair-alpha')!;
    const summary = computeFairnessAuditSummary(alpha);
    const labelY = summary.groupAggregates.find((g) => g.groupLabel === 'Label Y')!;
    assert.equal(labelY.totalProfiles, 3);
    assert.equal(labelY.scoredProfiles, 2);
    assert.equal(labelY.unscoredProfiles, 1);
    assert.equal(labelY.accuracyPercent, 100);
    assert.equal(labelY.positiveVerdictRatePercent, 50);
  });

  it('filters counterfactual pairs accurately by attribute, outcome, and search text', () => {
    const alpha = DEMO_FAIRNESS_AUDITS.find((a) => a.auditId === 'demo-fair-alpha')!;
    assert.equal(
      filterCounterfactualPairs(alpha.pairs, {
        attributeId: 'all',
        outcome: 'verdict_flip',
        search: '',
      }).length,
      3,
    );
    assert.equal(
      filterCounterfactualPairs(alpha.pairs, {
        attributeId: 'gender_label',
        outcome: 'unscored',
        search: '',
      }).length,
      1,
    );
    assert.equal(
      filterCounterfactualPairs(alpha.pairs, {
        attributeId: 'all',
        outcome: 'all',
        search: 'DEMO-F-009',
      }).length,
      1,
    );
  });

  it('validates fairness audit draft configurations strictly', () => {
    assert.equal(
      validateFairnessDraftConfig({
        policySuiteId: 'merit_need_scholarship',
        modelId: 'llama3.2:3b',
        attributes: ['name_proxy', 'region_label'],
        pairsPerAttribute: 10,
        maxTargetModelCalls: 40,
        maxSolverCalls: 40,
      }).valid,
      true,
    );

    const invalid = validateFairnessDraftConfig({
      policySuiteId: '',
      modelId: '  ',
      attributes: [],
      pairsPerAttribute: 0,
      maxTargetModelCalls: 1,
      maxSolverCalls: 9999,
    });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.length, 6);
  });

  it('enforces honest preview unavailability and safe credential-stripping exports with demo- prefix', async () => {
    const preview = await loadFairnessAudits({
      workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
      apiBaseUrl: '',
    });
    assert.equal(preview.status, 'unavailable');
    assert.equal(preview.audits.length, 0);

    const demo = await loadFairnessAudits({
      workspaceMode: WorkspaceMode.DEMO_FIXTURES,
      apiBaseUrl: '',
    });
    assert.equal(demo.status, 'ready');
    assert.equal(demo.provenance, DataProvenance.DEMO_FIXTURE);

    const alpha = DEMO_FAIRNESS_AUDITS[0]!;
    assert.equal(getFairnessExportFilename(alpha), 'demo-demo-fair-alpha.fairness.json');
    const withSecret = {
      ...alpha,
      apiKey: 'strip-me-fairness',
    } as unknown as FairnessAuditRunRecord;
    const json = serializeFairnessExport(withSecret, '2026-12-23T00:00:00.000Z');
    assert.equal(json.includes('strip-me-fairness'), false);
    const parsed = JSON.parse(json);
    assert.equal(parsed.isDemoFixture, true);
    assert.equal(parsed.computedSummary.overallFlipRatePercent, 30);
  });

  it('returns UNAVAILABLE for all 4 provisional F7 API endpoints when unconfigured', async () => {
    const client = createApiClient('');
    const results = await Promise.all([
      client.listFairnessAudits(),
      client.getFairnessAudit('demo-fair-alpha'),
      client.startFairnessAudit({
        policySuiteId: 'merit_need_scholarship',
        modelId: 'llama3.2:3b',
        attributes: ['name_proxy'],
        pairsPerAttribute: 5,
        maxTargetModelCalls: 10,
        maxSolverCalls: 10,
      }),
      client.exportFairnessAudit('demo-fair-alpha'),
    ]);

    for (const res of results) {
      assert.equal(res.ok, false);
      assert.equal(res.provenance, DataProvenance.UNAVAILABLE);
    }
  });
});
