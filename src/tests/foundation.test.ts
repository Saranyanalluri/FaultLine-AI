import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findNavigationItemByPath,
  NAVIGATION_GROUPS,
  NAVIGATION_ITEMS,
  searchNavigationItems,
} from '../app/navigation.ts';
import { createApiClient, isValidBackendUrlDraft } from '../services/apiClient.ts';
import {
  DataProvenance,
  FormalVerdict,
  NonVerdictOutcome,
} from '../types/domain.ts';
import {
  FORMAL_VERDICT_META,
  isFormalVerdict,
  isNonVerdictOutcome,
  NON_VERDICT_OUTCOME_META,
  PROVENANCE_META,
} from '../utils/verdicts.ts';

test('navigation defines all twelve unique routes across four groups', () => {
  const expectedPaths = [
    '/',
    '/policies',
    '/stress-test',
    '/failures',
    '/proofs',
    '/adaptive',
    '/minimizer',
    '/correction',
    '/transfer',
    '/fairness',
    '/experiments',
    '/settings',
  ];

  assert.equal(NAVIGATION_GROUPS.length, 4);
  assert.equal(NAVIGATION_ITEMS.length, 12);

  const actualPaths = NAVIGATION_ITEMS.map((item) => item.path);
  assert.deepEqual(actualPaths, expectedPaths);
  assert.equal(new Set(actualPaths).size, 12);
});

test('navigation lookup and search resolve expected destinations', () => {
  assert.equal(findNavigationItemByPath('/')?.label, 'Command Center');
  assert.equal(findNavigationItemByPath('/proofs/')?.label, 'Proof Inspector');
  assert.equal(findNavigationItemByPath('/does-not-exist'), undefined);

  assert.equal(searchNavigationItems('').length, 12);
  const z3Matches = searchNavigationItems('unsat core');
  assert.equal(z3Matches.length, 1);
  assert.equal(z3Matches[0]?.path, '/proofs');
});

test('formal verdicts and non-verdict outcomes remain strictly separated', () => {
  assert.deepEqual(Object.values(FormalVerdict), [
    'ELIGIBLE',
    'NOT_ELIGIBLE',
    'UNDETERMINABLE',
    'CONTRADICTORY',
  ]);
  assert.deepEqual(Object.values(NonVerdictOutcome), [
    'SOLVER_TIMEOUT',
    'SOLVER_UNKNOWN',
    'MALFORMED_MODEL_RESPONSE',
    'EXECUTION_ERROR',
  ]);

  assert.equal(Object.keys(FORMAL_VERDICT_META).length, 4);
  assert.equal(Object.keys(NON_VERDICT_OUTCOME_META).length, 4);
  assert.equal(Object.keys(PROVENANCE_META).length, 5);

  assert.equal(isFormalVerdict('ELIGIBLE'), true);
  assert.equal(isFormalVerdict('SOLVER_TIMEOUT'), false);
  assert.equal(isNonVerdictOutcome('MALFORMED_MODEL_RESPONSE'), true);
  assert.equal(isNonVerdictOutcome('CONTRADICTORY'), false);
});

test('API client returns explicit UNAVAILABLE when no backend URL is configured', async () => {
  const client = createApiClient('');
  assert.equal(client.isConfigured(), false);

  const result = await client.checkHealth();
  assert.equal(result.ok, false);
  assert.equal(result.provenance, DataProvenance.UNAVAILABLE);
  if (!result.ok) {
    assert.equal(result.error.code, 'BACKEND_UNAVAILABLE');
  }
});

test('backend URL validator allows blank drafts and http/https origins only', () => {
  assert.equal(isValidBackendUrlDraft(''), true);
  assert.equal(isValidBackendUrlDraft('http://127.0.0.1:8000'), true);
  assert.equal(isValidBackendUrlDraft('https://api.example.edu'), true);
  assert.equal(isValidBackendUrlDraft('ftp://localhost:21'), false);
  assert.equal(isValidBackendUrlDraft('not-a-url'), false);
});
