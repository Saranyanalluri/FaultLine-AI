import assert from 'node:assert/strict';
import test from 'node:test';
import { DEMO_REGISTRY_RECORDS } from '../fixtures';
import {
  createApiClient,
  extractFastApiErrorMessage,
  loadAdaptiveComparisons,
  loadCommandCenterData,
  loadCorrectionRuns,
  loadFailureEvidenceList,
  loadFairnessAudits,
  loadRegistryRecords,
  loadTransferRuns,
} from '../services';
import { DataProvenance, WorkspaceMode } from '../types';
import { deriveLoadStateFromCollection, deriveLoadStateFromFailure } from '../utils';

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('unconfigured client and unsafe non-HTTP(S) URLs return BACKEND_UNAVAILABLE without calling fetch', async () => {
  let called = false;
  const fetchImpl: typeof fetch = async () => {
    called = true;
    return jsonResponse({});
  };

  for (const url of ['', '   ', 'javascript:alert(1)', 'ftp://example.com', 'not-a-url']) {
    const client = createApiClient(url, { fetchImpl });
    assert.equal(client.isConfigured(), false);
    const res = await client.checkHealth();
    assert.equal(res.ok, false);
    assert.equal(res.provenance, DataProvenance.UNAVAILABLE);
    assert.equal(res.error.code, 'BACKEND_UNAVAILABLE');
  }
  assert.equal(called, false);
});

test('malformed JSON, non-JSON content type, and HTTP 204 return INVALID_RESPONSE with FAILED provenance', async () => {
  const badJsonFetch: typeof fetch = async () =>
    new Response('{not-valid-json', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const resBadJson = await createApiClient('http://127.0.0.1:8000', {
    fetchImpl: badJsonFetch,
  }).checkHealth();
  assert.equal(resBadJson.ok, false);
  assert.equal(resBadJson.provenance, DataProvenance.FAILED);
  assert.equal(resBadJson.error.code, 'INVALID_RESPONSE');

  const htmlFetch: typeof fetch = async () =>
    new Response('<html>oops</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  const resHtml = await createApiClient('http://127.0.0.1:8000', {
    fetchImpl: htmlFetch,
  }).checkHealth();
  assert.equal(resHtml.ok, false);
  assert.equal(resHtml.provenance, DataProvenance.FAILED);
  assert.equal(resHtml.error.code, 'INVALID_RESPONSE');

  const noContentFetch: typeof fetch = async () => new Response(null, { status: 204 });
  const res204 = await createApiClient('http://127.0.0.1:8000', {
    fetchImpl: noContentFetch,
  }).checkHealth();
  assert.equal(res204.ok, false);
  assert.equal(res204.provenance, DataProvenance.FAILED);
  assert.equal(res204.error.code, 'INVALID_RESPONSE');
});

test('valid JSON with wrong shape or missing fields returns SCHEMA_MISMATCH', async () => {
  // Health response missing boolean flags
  const clientBadHealth = createApiClient('http://127.0.0.1:8000', {
    fetchImpl: async () => jsonResponse({ status: 'ok', z3Available: 'yes' }),
  });
  const badHealth = await clientBadHealth.checkHealth();
  assert.equal(badHealth.ok, false);
  assert.equal(badHealth.provenance, DataProvenance.FAILED);
  assert.equal(badHealth.error.code, 'SCHEMA_MISMATCH');

  // List endpoint returning object instead of array
  const clientObjForList = createApiClient('http://127.0.0.1:8000', {
    fetchImpl: async () => jsonResponse({ items: [] }),
  });
  const badList = await clientObjForList.listRegistryExperiments();
  assert.equal(badList.ok, false);
  assert.equal(badList.provenance, DataProvenance.FAILED);
  assert.equal(badList.error.code, 'SCHEMA_MISMATCH');

  // Export envelope missing credentialsExcluded: true
  const clientBadExport = createApiClient('http://127.0.0.1:8000', {
    fetchImpl: async () =>
      jsonResponse({
        schemaVersion: '0.1.0-provisional',
        exportedAtIso: '2026-12-23T08:00:00.000Z',
        credentialsExcluded: false,
      }),
  });
  const badExport = await clientBadExport.exportCaseEvidence('CASE-1');
  assert.equal(badExport.ok, false);
  assert.equal(badExport.error.code, 'SCHEMA_MISMATCH');
});

test('HTTP 422 Pydantic details and HTTP 500 error messages are parsed safely with x-request-id', async () => {
  const pydanticPayload = {
    detail: [{ loc: ['body', 'policy'], msg: 'Field required', type: 'missing' }],
  };
  assert.equal(extractFastApiErrorMessage(pydanticPayload), 'body.policy: Field required');

  const client422 = createApiClient('http://127.0.0.1:8000', {
    fetchImpl: async () =>
      jsonResponse(pydanticPayload, 422, { 'x-request-id': 'req-422-abc' }),
  });
  const res422 = await client422.listFailures();
  assert.equal(res422.ok, false);
  assert.equal(res422.provenance, DataProvenance.FAILED);
  assert.equal(res422.error.code, 'HTTP_ERROR');
  assert.equal(res422.error.statusCode, 422);
  assert.equal(res422.error.requestId, 'req-422-abc');
  assert.ok(res422.error.message.includes('body.policy: Field required'));

  const client500 = createApiClient('http://127.0.0.1:8000', {
    fetchImpl: async () => jsonResponse({ detail: 'Z3 solver crashed' }, 500),
  });
  const res500 = await client500.listExperiments();
  assert.equal(res500.ok, false);
  assert.equal(res500.provenance, DataProvenance.FAILED);
  assert.equal(res500.error.code, 'HTTP_ERROR');
  assert.ok(res500.error.message.includes('Z3 solver crashed'));
});

test('network failure returns NETWORK_ERROR with UNAVAILABLE provenance', async () => {
  const client = createApiClient('http://127.0.0.1:8000', {
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  const res = await client.checkHealth();
  assert.equal(res.ok, false);
  assert.equal(res.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(res.error.code, 'NETWORK_ERROR');
});

test('request timeout returns TIMEOUT and caller AbortSignal returns CANCELLED', async () => {
  const hangingFetch: typeof fetch = (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  // Timeout case
  const timeoutClient = createApiClient('http://127.0.0.1:8000', {
    timeoutMs: 25,
    fetchImpl: hangingFetch,
  });
  const timedOut = await timeoutClient.checkHealth();
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(timedOut.error.code, 'TIMEOUT');

  // Pre-aborted caller signal
  const preAborted = new AbortController();
  preAborted.abort();
  const cancelClient = createApiClient('http://127.0.0.1:8000', {
    timeoutMs: 5000,
    fetchImpl: hangingFetch,
  });
  const cancelledBefore = await cancelClient.checkHealth({ signal: preAborted.signal });
  assert.equal(cancelledBefore.ok, false);
  assert.equal(cancelledBefore.error.code, 'CANCELLED');

  // In-flight caller abort
  const inFlight = new AbortController();
  setTimeout(() => inFlight.abort(), 15);
  const cancelledMid = await cancelClient.checkHealth({ signal: inFlight.signal });
  assert.equal(cancelledMid.ok, false);
  assert.equal(cancelledMid.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(cancelledMid.error.code, 'CANCELLED');
});

test('FRONTEND_PREVIEW never fires fetch across repositories even with a saved URL draft', async () => {
  let fetchCount = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCount += 1;
    return jsonResponse([]);
  };
  const args = {
    workspaceMode: WorkspaceMode.FRONTEND_PREVIEW,
    apiBaseUrl: 'http://127.0.0.1:8000',
    fetchImpl,
  };

  const cc = await loadCommandCenterData({ ...args, experimentId: null });
  const fe = await loadFailureEvidenceList(args);
  const ad = await loadAdaptiveComparisons(args);
  const co = await loadCorrectionRuns(args);
  const tr = await loadTransferRuns(args);
  const fa = await loadFairnessAudits(args);
  const re = await loadRegistryRecords(args);

  assert.equal(fetchCount, 0);
  for (const state of [
    cc.loadState,
    fe.loadState,
    ad.loadState,
    co.loadState,
    tr.loadState,
    fa.loadState,
    re.loadState,
  ]) {
    assert.equal(state, 'unavailable');
  }
});

test('failed LIVE_BACKEND requests never fall back to DEMO_FIXTURES in any repository', async () => {
  const failingFetch: typeof fetch = async () =>
    jsonResponse({ detail: 'Backend error' }, 503);
  const args = {
    workspaceMode: WorkspaceMode.LIVE_BACKEND,
    apiBaseUrl: 'http://127.0.0.1:8000',
    fetchImpl: failingFetch,
  };

  const cc = await loadCommandCenterData({ ...args, experimentId: 'exp-1' });
  const fe = await loadFailureEvidenceList(args);
  const ad = await loadAdaptiveComparisons(args);
  const co = await loadCorrectionRuns(args);
  const tr = await loadTransferRuns(args);
  const fa = await loadFairnessAudits(args);
  const re = await loadRegistryRecords(args);

  assert.equal(cc.experiments.length, 0);
  assert.equal(cc.summary.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(cc.loadState, 'failed');

  assert.equal(fe.records.length, 0);
  assert.equal(fe.provenance, DataProvenance.FAILED);
  assert.equal(fe.loadState, 'failed');

  assert.equal(ad.records.length, 0);
  assert.equal(ad.provenance, DataProvenance.FAILED);
  assert.equal(ad.loadState, 'failed');

  assert.equal(co.runs.length, 0);
  assert.equal(co.provenance, DataProvenance.FAILED);
  assert.equal(co.loadState, 'failed');

  assert.equal(tr.runs.length, 0);
  assert.equal(tr.provenance, DataProvenance.FAILED);
  assert.equal(tr.loadState, 'failed');

  assert.equal(fa.audits.length, 0);
  assert.equal(fa.provenance, DataProvenance.FAILED);
  assert.equal(fa.loadState, 'failed');

  assert.equal(re.records.length, 0);
  assert.equal(re.provenance, DataProvenance.FAILED);
  assert.equal(re.loadState, 'failed');
});

test('empty array from LIVE_BACKEND reports empty loadState with BACKEND_VERIFIED provenance', async () => {
  const emptyFetch: typeof fetch = async () => jsonResponse([]);
  const args = {
    workspaceMode: WorkspaceMode.LIVE_BACKEND,
    apiBaseUrl: 'http://127.0.0.1:8000',
    fetchImpl: emptyFetch,
  };

  const cc = await loadCommandCenterData({ ...args, experimentId: null });
  const re = await loadRegistryRecords(args);
  const fa = await loadFairnessAudits(args);

  assert.equal(cc.loadState, 'empty');
  assert.equal(re.loadState, 'empty');
  assert.equal(re.provenance, DataProvenance.BACKEND_VERIFIED);
  assert.equal(fa.loadState, 'empty');
  assert.equal(fa.provenance, DataProvenance.BACKEND_VERIFIED);
});

test('valid BackendHealthResponse and RegistryExperimentRecord[] succeed with BACKEND_VERIFIED', async () => {
  const validHealth = {
    status: 'ok',
    z3Available: true,
    ollamaAvailable: false,
    checkedAtIso: '2026-12-23T08:00:00.000Z',
    schemaVersion: '0.1.0-provisional',
  };
  const healthRes = await createApiClient('http://127.0.0.1:8000', {
    fetchImpl: async () => jsonResponse(validHealth),
  }).checkHealth();
  assert.equal(healthRes.ok, true);
  assert.equal(healthRes.provenance, DataProvenance.BACKEND_VERIFIED);
  assert.equal(healthRes.data.z3Available, true);

  const sampleBackendRecord = {
    ...DEMO_REGISTRY_RECORDS[0],
    source: 'backend',
    provenance: DataProvenance.BACKEND_VERIFIED,
  };
  const regRes = await loadRegistryRecords({
    workspaceMode: WorkspaceMode.LIVE_BACKEND,
    apiBaseUrl: 'http://127.0.0.1:8000',
    fetchImpl: async () => jsonResponse([sampleBackendRecord]),
  });
  assert.equal(regRes.loadState, 'verified');
  assert.equal(regRes.provenance, DataProvenance.BACKEND_VERIFIED);
  assert.equal(regRes.records.length, 1);
});

test('dataState helpers map failure provenance and collection counts accurately', () => {
  assert.equal(deriveLoadStateFromFailure(DataProvenance.FAILED), 'failed');
  assert.equal(deriveLoadStateFromFailure(DataProvenance.UNAVAILABLE), 'unavailable');
  assert.equal(deriveLoadStateFromCollection(0), 'empty');
  assert.equal(deriveLoadStateFromCollection(3), 'verified');
});
