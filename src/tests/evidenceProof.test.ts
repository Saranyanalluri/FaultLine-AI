import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEMO_EVIDENCE_RECORDS,
  HANDCRAFTED_PROOF_EXAMPLE,
} from '../fixtures/evidenceDemo.ts';
import { DEMO_COMMAND_CENTER_SUMMARIES } from '../fixtures/commandCenterDemo.ts';
import { DEMO_EXPERIMENT_RUNS } from '../fixtures/experimentDemo.ts';
import { createApiClient } from '../services/apiClient.ts';
import {
  loadFailureEvidenceList,
  resolveEvidenceByCaseId,
} from '../services/evidenceRepository.ts';
import { DataProvenance, FormalVerdict, WorkspaceMode } from '../types/domain.ts';
import {
  FailureEvidenceRecord,
  FailureExplorerFilterOptions,
} from '../types/evidence.ts';
import {
  getEvidenceExportFilename,
  serializeEvidenceExport,
} from '../utils/evidenceExport.ts';
import {
  EXECUTION_OUTCOME_META,
  REASONING_FAILURE_META,
  isReasoningFailureClass,
} from '../utils/evidenceTaxonomy.ts';
import {
  computeFailureSummaryMetrics,
  filterAndSortEvidenceRecords,
  findDifferingWitnessFields,
  getReproducibilityCompleteness,
  interpretSatisfiabilityMatrix,
} from '../utils/proofSemantics.ts';

const BASE_FILTERS: FailureExplorerFilterOptions = {
  search: '',
  experimentId: 'all',
  modelId: 'all',
  mutationCategory: 'all',
  classification: 'all',
  modelVerdict: 'all',
  formalVerdict: 'all',
  evaluationStatus: 'all',
  evidenceAvailability: 'all',
  provenance: 'all',
  sortKey: 'caseId',
  sortDirection: 'asc',
};

describe('F4 Evidence & Proof Inspector', () => {
  it('separates reasoning failure classes from execution outcome classes', () => {
    const reasoningKeys = Object.keys(REASONING_FAILURE_META);
    const executionKeys = Object.keys(EXECUTION_OUTCOME_META);
    assert.ok(reasoningKeys.length >= 11);
    assert.ok(executionKeys.length >= 8);

    for (const key of reasoningKeys) {
      assert.equal(executionKeys.includes(key), false);
      assert.equal(
        isReasoningFailureClass(key as keyof typeof REASONING_FAILURE_META),
        true,
      );
    }
    for (const key of executionKeys) {
      assert.equal(
        isReasoningFailureClass(key as keyof typeof EXECUTION_OUTCOME_META),
        false,
      );
    }
  });

  it('keeps execution failures separated from reasoning failures in demo records', () => {
    const malformed = DEMO_EVIDENCE_RECORDS.find((r) => r.caseId === 'DEMO-A-177');
    const timeout = DEMO_EVIDENCE_RECORDS.find((r) => r.caseId === 'DEMO-B-072');
    assert.ok(malformed);
    assert.ok(timeout);
    assert.equal(malformed.reasoningFailureClasses.length, 0);
    assert.deepEqual(malformed.executionOutcomeClasses, ['malformed_model_response']);
    assert.equal(malformed.evaluationStatus, 'unscored_outcome');

    assert.equal(timeout.reasoningFailureClasses.length, 0);
    assert.deepEqual(timeout.executionOutcomeClasses, ['solver_timeout']);
    assert.equal(timeout.evaluationStatus, 'unscored_outcome');
  });

  it('interprets all four documented SAT/UNSAT matrix combinations accurately', () => {
    assert.equal(interpretSatisfiabilityMatrix('SAT', 'UNSAT').verdict, FormalVerdict.ELIGIBLE);
    assert.equal(interpretSatisfiabilityMatrix('UNSAT', 'SAT').verdict, FormalVerdict.NOT_ELIGIBLE);
    assert.equal(interpretSatisfiabilityMatrix('SAT', 'SAT').verdict, FormalVerdict.UNDETERMINABLE);
    assert.equal(interpretSatisfiabilityMatrix('UNSAT', 'UNSAT').verdict, FormalVerdict.CONTRADICTORY);
  });

  it('never forces UNKNOWN, TIMEOUT, ERROR, or NOT_EXECUTED into a formal verdict', () => {
    const invalidStatuses = ['UNKNOWN', 'TIMEOUT', 'ERROR', 'NOT_EXECUTED'] as const;
    for (const a of invalidStatuses) {
      const resA = interpretSatisfiabilityMatrix(a, 'SAT');
      assert.equal(resA.verdict, null);
      assert.equal(resA.resolved, false);

      const resB = interpretSatisfiabilityMatrix('SAT', a);
      assert.equal(resB.verdict, null);
      assert.equal(resB.resolved, false);
    }
  });

  it('distinguishes handcrafted witnesses from solver-generated witnesses', () => {
    assert.equal(HANDCRAFTED_PROOF_EXAMPLE.witnessA.origin, 'handcrafted_illustrative');
    assert.equal(HANDCRAFTED_PROOF_EXAMPLE.witnessB.origin, 'handcrafted_illustrative');
    assert.equal(HANDCRAFTED_PROOF_EXAMPLE.witnessA.provenance, DataProvenance.DEMO_FIXTURE);
    assert.equal(HANDCRAFTED_PROOF_EXAMPLE.witnessB.provenance, DataProvenance.DEMO_FIXTURE);

    for (const rec of DEMO_EVIDENCE_RECORDS) {
      for (const w of rec.verificationEvidence.witnesses) {
        assert.equal(w.origin, 'handcrafted_illustrative');
        assert.equal(w.provenance, DataProvenance.DEMO_FIXTURE);
      }
    }
  });

  it('keeps expected verdicts distinct from actual solver verdicts in demo fixtures', () => {
    for (const rec of DEMO_EVIDENCE_RECORDS) {
      assert.equal(rec.provenance, DataProvenance.DEMO_FIXTURE);
      assert.equal(rec.formalVerdict, null);
      assert.equal(rec.verificationEvidence.recordedFormalVerdict, null);
      assert.equal(rec.verificationEvidence.queryA.status, 'NOT_EXECUTED');
      assert.equal(rec.verificationEvidence.queryB.status, 'NOT_EXECUTED');
      assert.equal(rec.verificationEvidence.unsatCore, null);
    }

    const missingIncome = DEMO_EVIDENCE_RECORDS.find((r) => r.caseId === 'DEMO-A-014');
    assert.ok(missingIncome);
    assert.equal(missingIncome.expectedVerdict, FormalVerdict.UNDETERMINABLE);
    assert.equal(missingIncome.verificationEvidence.illustrativeExpectation?.expectedVerdict, FormalVerdict.UNDETERMINABLE);
  });

  it('resolves shared case IDs across F1, F3, and F4 without silently substituting unknown IDs', async () => {
    const f1AlphaIds = new Set(
      (DEMO_COMMAND_CENTER_SUMMARIES['demo-exp-alpha']?.recentFailures ?? []).map((f) => f.caseId),
    );
    const f1BetaIds = new Set(
      (DEMO_COMMAND_CENTER_SUMMARIES['demo-exp-beta']?.recentFailures ?? []).map((f) => f.caseId),
    );
    for (const rec of DEMO_EVIDENCE_RECORDS) {
      assert.ok(f1AlphaIds.has(rec.caseId) || f1BetaIds.has(rec.caseId));
    }

    const linkedIds = DEMO_EXPERIMENT_RUNS.flatMap((run) =>
      run.cases.map((c) => c.linkedFailureCaseId).filter((id): id is string => Boolean(id)),
    );
    assert.ok(linkedIds.length >= 2);
    for (const id of linkedIds) {
      const resolved = await resolveEvidenceByCaseId({
        workspaceMode: WorkspaceMode.DEMO_FIXTURES,
        caseId: id,
        apiBaseUrl: '',
      });
      assert.equal(resolved.status, 'found');
      assert.equal(resolved.record?.caseId, id);
    }

    const missing = await resolveEvidenceByCaseId({
      workspaceMode: WorkspaceMode.DEMO_FIXTURES,
      caseId: 'DOES-NOT-EXIST-999',
      apiBaseUrl: '',
    });
    assert.equal(missing.status, 'not_found');
    assert.equal(missing.record, null);

    const preview = await loadFailureEvidenceList({
      workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
      apiBaseUrl: '',
    });
    assert.equal(preview.status, 'unavailable');
    assert.equal(preview.records.length, 0);
  });

  it('preserves immutable policy snapshot inside every evidence record', () => {
    for (const rec of DEMO_EVIDENCE_RECORDS) {
      assert.ok(rec.policySnapshot.snapshotAtIso.length > 0);
      assert.ok(rec.policySnapshot.policy.policyId.length > 0);
      assert.ok(rec.policySnapshot.policy.fields.length > 0);
    }
  });

  it('filters and sorts failure evidence records deterministically', () => {
    const onlyUnscored = filterAndSortEvidenceRecords(DEMO_EVIDENCE_RECORDS, {
      ...BASE_FILTERS,
      evaluationStatus: 'unscored_outcome',
    });
    assert.equal(onlyUnscored.length, 2);

    const onlyFalseCertainty = filterAndSortEvidenceRecords(DEMO_EVIDENCE_RECORDS, {
      ...BASE_FILTERS,
      classification: 'false_certainty',
    });
    assert.deepEqual(
      onlyFalseCertainty.map((r) => r.caseId),
      ['DEMO-A-014'],
    );

    const descSorted = filterAndSortEvidenceRecords(DEMO_EVIDENCE_RECORDS, {
      ...BASE_FILTERS,
      sortKey: 'caseId',
      sortDirection: 'desc',
    });
    assert.equal(descSorted[0]?.caseId, 'DEMO-B-072');
  });

  it('identifies differing witness fields while keeping exact values', () => {
    const diff = findDifferingWitnessFields(
      HANDCRAFTED_PROOF_EXAMPLE.witnessA,
      HANDCRAFTED_PROOF_EXAMPLE.witnessB,
    );
    assert.deepEqual(Array.from(diff), ['annual_family_income']);
  });

  it('reports honest reproducibility completeness and never claims complete when fields are null', () => {
    const rec = DEMO_EVIDENCE_RECORDS[0]!;
    const comp = getReproducibilityCompleteness(rec.reproducibility);
    assert.equal(comp.totalFields, 19);
    assert.equal(comp.fullyReproducible, false);
    assert.ok(comp.missingFields.includes('policySnapshotHash'));
    assert.ok(comp.missingFields.includes('solverVersion'));
  });

  it('computes honest summary metrics returning null when unavailable or signatures absent', () => {
    const emptyMetrics = computeFailureSummaryMetrics([], 'none', DataProvenance.UNAVAILABLE);
    for (const m of emptyMetrics) {
      assert.equal(m.value, null);
      assert.equal(m.provenance, DataProvenance.UNAVAILABLE);
    }

    const demoMetrics = computeFailureSummaryMetrics(
      DEMO_EVIDENCE_RECORDS,
      'all',
      DataProvenance.DEMO_FIXTURE,
    );
    const unscored = demoMetrics.find((m) => m.id === 'unscored_outcomes');
    const sigs = demoMetrics.find((m) => m.id === 'unique_failure_signatures');
    assert.equal(unscored?.value, 2);
    assert.equal(sigs?.value, 4);

    const noSigRecords = DEMO_EVIDENCE_RECORDS.filter((r) => r.failureSignature === null);
    const noSigMetrics = computeFailureSummaryMetrics(
      noSigRecords,
      'unscored',
      DataProvenance.DEMO_FIXTURE,
    );
    assert.equal(noSigMetrics.find((m) => m.id === 'unique_failure_signatures')?.value, null);
  });

  it('exports safe JSON with demo prefix, provenance preservation, and credential stripping', () => {
    const source = DEMO_EVIDENCE_RECORDS[0]!;
    assert.equal(getEvidenceExportFilename(source), 'demo-DEMO-A-014.evidence.json');

    const withSecrets = {
      ...source,
      apiKey: 'secret-should-strip',
      nested: { bearerToken: 'also-strip', safeField: 'keep' },
    } as unknown as FailureEvidenceRecord;

    const json = serializeEvidenceExport(withSecrets, '2026-12-23T00:00:00.000Z');
    assert.equal(json.includes('secret-should-strip'), false);
    assert.equal(json.includes('also-strip'), false);
    assert.equal(json.includes('"safeField": "keep"'), true);

    const parsed = JSON.parse(json) as {
      envelopeType: string;
      credentialsExcluded: boolean;
      isDemoFixture: boolean;
      evidence: FailureEvidenceRecord;
    };
    assert.equal(parsed.envelopeType, 'faultline_case_evidence');
    assert.equal(parsed.credentialsExcluded, true);
    assert.equal(parsed.isDemoFixture, true);
    assert.equal(parsed.evidence.provenance, DataProvenance.DEMO_FIXTURE);
    assert.equal(parsed.evidence.formalVerdict, null);
    assert.equal(parsed.evidence.verificationEvidence.unsatCore, null);
  });

  it('returns UNAVAILABLE from all provisional F4 API client endpoints when unconfigured', async () => {
    const client = createApiClient('');
    const calls = [
      client.listFailures(),
      client.getFailure('DEMO-A-014'),
      client.getCase('DEMO-A-014'),
      client.getCaseEvidence('DEMO-A-014'),
      client.getCaseVerification('DEMO-A-014'),
      client.exportCaseEvidence('DEMO-A-014'),
    ];
    const results = await Promise.all(calls);
    for (const res of results) {
      assert.equal(res.ok, false);
      assert.equal(res.provenance, DataProvenance.UNAVAILABLE);
    }
  });
});
