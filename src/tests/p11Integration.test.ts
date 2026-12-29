import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createApiClient,
  loadAdaptiveComparisons,
  loadCommandCenterData,
  loadCorrectionRuns,
  loadFailureEvidenceList,
  loadFairnessAudits,
  loadRegistryRecords,
  loadTransferRuns,
  resolveMinimizationByCaseId,
} from '../services';
import { DataProvenance, WorkspaceMode } from '../types';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('P11 live-backend repositories validate backend payloads and preserve DEMO_FIXTURE provenance', async () => {
  const routes: Record<string, unknown> = {
    '/health': {
      status: 'degraded',
      z3Available: true,
      ollamaAvailable: false,
      checkedAtIso: '2026-12-27T12:00:00.000Z',
      schemaVersion: '0.1.0-provisional',
    },
    '/experiments': [
      {
        id: 'e2e-exp-1',
        name: 'E2E Mock Suite',
        domain: 'scholarship_eligibility',
        modelId: 'llama3.2:3b',
        provenance: 'DEMO_FIXTURE',
        status: 'completed',
        createdAtIso: '2026-12-27T12:00:00.000Z',
        note: 'Controlled mock E2E.',
      },
    ],
    '/command-center/summary?experiment_id=e2e-exp-1': {
      experiment: null,
      provenance: 'DEMO_FIXTURE',
      dataOriginNotice: 'Controlled mock E2E.',
      signatureDefinition: 'formal_verdict | evaluation_outcome | reasoning_failure_class',
      metrics: [],
      failureDistribution: null,
      verdictPerformance: null,
      discoveryComparison: null,
      correctionTransfer: null,
      recentFailures: [],
    },
    '/failures': [
      {
        caseId: 'ref-basic-conflict',
        experimentId: 'e2e-exp-1',
        provenance: 'DEMO_FIXTURE',
      },
    ],
    '/adaptive/comparisons': [
      {
        comparisonId: 'e2e-cmp-1',
        provenance: 'DEMO_FIXTURE',
      },
    ],
    '/minimizer/runs': [
      {
        minimizationId: 'e2e-min-1',
        sourceCaseId: 'ref-basic-conflict',
        provenance: 'DEMO_FIXTURE',
      },
    ],
    '/correction/runs': [
      {
        runId: 'e2e-corr-1',
        provenance: 'DEMO_FIXTURE',
        cases: [],
      },
    ],
    '/transfer/runs': [
      {
        transferRunId: 'e2e-tx-1',
        provenance: 'DEMO_FIXTURE',
      },
    ],
    '/fairness/audits': [
      {
        auditId: 'e2e-fair-1',
        provenance: 'DEMO_FIXTURE',
        pairs: [],
      },
    ],
    '/registry/experiments': [
      {
        id: 'e2e-exp-1',
        title: 'E2E Mock Suite',
        source: 'backend',
        provenance: 'DEMO_FIXTURE',
        configSnapshot: {},
        reproducibility: {},
      },
    ],
  };

  const fetchImpl: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const key = `${url.pathname}${url.search}`;
    if (key in routes) {
      return json(routes[key]);
    }
    return json({ detail: `Not found: ${key}` }, 404);
  };

  const baseArgs = {
    workspaceMode: WorkspaceMode.LIVE_BACKEND,
    apiBaseUrl: 'http://127.0.0.1:8000',
    fetchImpl,
  };

  const health = await createApiClient(baseArgs.apiBaseUrl, { fetchImpl }).checkHealth();
  assert.equal(health.ok, true);
  assert.equal(health.data.z3Available, true);
  assert.equal(health.data.ollamaAvailable, false);

  const cc = await loadCommandCenterData({ ...baseArgs, experimentId: 'e2e-exp-1' });
  assert.equal(cc.loadState, 'verified');
  assert.equal(cc.summary.provenance, DataProvenance.DEMO_FIXTURE);

  const fe = await loadFailureEvidenceList(baseArgs);
  assert.equal(fe.loadState, 'verified');
  assert.equal(fe.records[0]?.caseId, 'ref-basic-conflict');

  const ad = await loadAdaptiveComparisons(baseArgs);
  assert.equal(ad.loadState, 'verified');
  assert.equal(ad.records[0]?.comparisonId, 'e2e-cmp-1');

  const mn = await resolveMinimizationByCaseId({ ...baseArgs, caseId: 'ref-basic-conflict' });
  assert.equal(mn.status, 'found');
  assert.equal(mn.record?.minimizationId, 'e2e-min-1');

  const co = await loadCorrectionRuns(baseArgs);
  assert.equal(co.loadState, 'verified');
  assert.equal(co.runs[0]?.runId, 'e2e-corr-1');

  const tr = await loadTransferRuns(baseArgs);
  assert.equal(tr.loadState, 'verified');
  assert.equal(tr.runs[0]?.transferRunId, 'e2e-tx-1');

  const fa = await loadFairnessAudits(baseArgs);
  assert.equal(fa.loadState, 'verified');
  assert.equal(fa.audits[0]?.auditId, 'e2e-fair-1');

  const rg = await loadRegistryRecords(baseArgs);
  assert.equal(rg.loadState, 'verified');
  assert.equal(rg.records[0]?.id, 'e2e-exp-1');
});
