import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BASIC_SCHOLARSHIP_REFERENCE_CASES,
  BUNDLED_POLICY_TEMPLATES,
  cloneApplicantCase,
  clonePolicyDocument,
  HANDCRAFTED_EXPECTATION_LABEL,
  RECRUITMENT_SCREENING_TEMPLATE,
  SCHOLARSHIP_BASIC_TEMPLATE,
  SCHOLARSHIP_CONDITIONAL_TEMPLATE,
  SYNTHETIC_POLICY_LABEL,
} from '../fixtures/policyTemplates.ts';
import { FaultLineApiClient } from '../services/apiClient.ts';
import { DataProvenance, FormalVerdict } from '../types/domain.ts';
import {
  ExpressionNode,
  POLICY_LIMITS,
  POLICY_SCHEMA_VERSION,
  PolicyDocument,
} from '../types/policy.ts';
import {
  compareExactDecimals,
  countExpressionNodes,
  getExpressionDepth,
  isExactDecimalString,
  isExactIntegerString,
} from '../utils/policyAst.ts';
import {
  deleteLocalDraft,
  loadLocalPolicyDrafts,
  POLICY_DRAFTS_STORAGE_KEY,
  saveLocalPolicyDrafts,
  StorageLike,
  upsertLocalDraft,
} from '../utils/policyDraftStorage.ts';
import {
  renderApplicantCaseNaturalLanguage,
  renderPolicyNaturalLanguage,
} from '../utils/policyRenderer.ts';
import {
  importApplicantCaseJson,
  importPolicyJson,
  serializeApplicantCaseExport,
  serializePolicyExport,
} from '../utils/policySerialization.ts';
import {
  STRUCTURAL_VALID_LABEL,
  validateApplicantCase,
  validatePolicyStructure,
} from '../utils/policyValidation.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test('bundled synthetic templates pass structural validation with zero demographic fields', () => {
  assert.equal(BUNDLED_POLICY_TEMPLATES.length, 3);
  const demographicTerms = ['gender', 'race', 'caste', 'religion', 'ethnicity', 'age', 'nationality'];

  for (const template of BUNDLED_POLICY_TEMPLATES) {
    assert.equal(template.schemaVersion, POLICY_SCHEMA_VERSION);
    assert.equal(template.provenance, 'synthetic_template');
    assert.equal(template.sourceLabel, SYNTHETIC_POLICY_LABEL);
    assert.equal(template.isImmutableTemplate, true);

    for (const field of template.fields) {
      const lowered = `${field.id} ${field.label}`.toLowerCase();
      for (const term of demographicTerms) {
        assert.ok(
          !lowered.includes(term),
          `Unexpected demographic term "${term}" found in field "${field.id}"`,
        );
      }
    }

    const report = validatePolicyStructure(template);
    assert.equal(
      report.valid,
      true,
      `Template ${template.policyId} failed: ${report.issues.map((i) => i.message).join('; ')}`,
    );
    assert.equal(report.errorCount, 0);
    assert.equal(report.statusLabel, STRUCTURAL_VALID_LABEL);
  }
});

test('nested AST serialization preserves conditional AND/OR/NOT structures intact', () => {
  const conditional = clonePolicyDocument(SCHOLARSHIP_CONDITIONAL_TEMPLATE);
  const exported = serializePolicyExport(conditional, '2026-12-23T00:00:00.000Z');
  const imported = importPolicyJson(exported);
  assert.equal(imported.ok, true);
  if (!imported.ok) return;

  assert.deepEqual(imported.policy.expression, conditional.expression);
  assert.equal(imported.policy.provenance, 'imported_unverified');
  assert.equal(imported.policy.isImmutableTemplate, false);

  // Recruitment cross-domain template round trip
  const recruitmentJson = serializePolicyExport(
    RECRUITMENT_SCREENING_TEMPLATE,
    '2026-12-23T00:00:00.000Z',
  );
  const recruitmentRes = importPolicyJson(recruitmentJson);
  assert.equal(recruitmentRes.ok, true);
  if (!recruitmentRes.ok) return;
  assert.deepEqual(recruitmentRes.policy.expression, RECRUITMENT_SCREENING_TEMPLATE.expression);

  // NOT node round trip
  const withNot = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  withNot.isImmutableTemplate = false;
  withNot.expression = {
    id: 'root_and_not',
    kind: 'group',
    operator: 'AND',
    children: [
      {
        id: 'not_income',
        kind: 'not',
        child: {
          id: 'inc_gt_5l',
          kind: 'comparison',
          fieldId: 'annual_family_income',
          operator: 'gt',
          value: { kind: 'integer', raw: '500000' },
        },
      },
      {
        id: 'cgpa_ok',
        kind: 'comparison',
        fieldId: 'cgpa',
        operator: 'gte',
        value: { kind: 'decimal', raw: '8.0' },
      },
    ],
  };
  const notJson = serializePolicyExport(withNot);
  const notRes = importPolicyJson(notJson);
  assert.equal(notRes.ok, true);
  if (!notRes.ok) return;
  assert.equal(notRes.policy.expression.kind, 'group');
  if (notRes.policy.expression.kind === 'group') {
    assert.equal(notRes.policy.expression.children[0]?.kind, 'not');
  }
});

test('structural validator enforces AND/OR arity >= 2 and permits single-child NOT', () => {
  const oneChildAnd = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  oneChildAnd.expression = {
    id: 'bad_and',
    kind: 'group',
    operator: 'AND',
    children: [
      {
        id: 'only_child',
        kind: 'comparison',
        fieldId: 'cgpa',
        operator: 'gte',
        value: { kind: 'decimal', raw: '8.0' },
      },
    ],
  };
  const andReport = validatePolicyStructure(oneChildAnd);
  assert.equal(andReport.valid, false);
  assert.ok(andReport.issues.some((i) => i.code === 'GROUP_ARITY_INVALID'));

  const emptyOr = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  emptyOr.expression = { id: 'bad_or', kind: 'group', operator: 'OR', children: [] };
  const orReport = validatePolicyStructure(emptyOr);
  assert.equal(orReport.valid, false);
  assert.ok(orReport.issues.some((i) => i.code === 'GROUP_ARITY_INVALID'));

  const validNot = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  validNot.expression = {
    id: 'good_not',
    kind: 'not',
    child: {
      id: 'cgpa_lt_5',
      kind: 'comparison',
      fieldId: 'cgpa',
      operator: 'lt',
      value: { kind: 'decimal', raw: '5.0' },
    },
  };
  assert.equal(validatePolicyStructure(validNot).valid, true);
});

test('structural validator checks field/operator compatibility, duplicates, and missing references', () => {
  const badOpOnBool = clonePolicyDocument(SCHOLARSHIP_CONDITIONAL_TEMPLATE);
  badOpOnBool.expression = {
    id: 'bad_bool_cmp',
    kind: 'comparison',
    fieldId: 'full_time_enrollment',
    operator: 'gte',
    value: { kind: 'boolean', value: true },
  };
  const boolReport = validatePolicyStructure(badOpOnBool);
  assert.equal(boolReport.valid, false);
  assert.ok(boolReport.issues.some((i) => i.code === 'OPERATOR_TYPE_MISMATCH'));

  const boolPredOnDecimal = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  boolPredOnDecimal.expression = {
    id: 'bad_pred',
    kind: 'boolean_predicate',
    fieldId: 'cgpa',
    expected: true,
  };
  const predReport = validatePolicyStructure(boolPredOnDecimal);
  assert.equal(predReport.valid, false);
  assert.ok(predReport.issues.some((i) => i.code === 'OPERATOR_TYPE_MISMATCH'));

  const dupField = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  dupField.fields = [
    ...dupField.fields,
    {
      id: 'cgpa',
      label: 'Duplicate CGPA',
      description: 'Duplicate id check',
      type: 'decimal',
    },
  ];
  const dupReport = validatePolicyStructure(dupField);
  assert.equal(dupReport.valid, false);
  assert.ok(dupReport.issues.some((i) => i.code === 'FIELD_ID_DUPLICATE'));

  const invalidId = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  invalidId.fields = [
    { id: 'BadCamelCase!', label: 'Invalid', description: '', type: 'boolean' },
  ];
  const idReport = validatePolicyStructure(invalidId);
  assert.equal(idReport.valid, false);
  assert.ok(idReport.issues.some((i) => i.code === 'FIELD_ID_INVALID'));
  assert.ok(idReport.issues.some((i) => i.code === 'FIELD_REFERENCE_MISSING'));

  // Missing field reference
  const missingRef = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  missingRef.expression = {
    id: 'orphan_cmp',
    kind: 'comparison',
    fieldId: 'nonexistent_field',
    operator: 'gte',
    value: { kind: 'decimal', raw: '1.0' },
  };
  const refReport = validatePolicyStructure(missingRef);
  assert.equal(refReport.valid, false);
  assert.ok(refReport.issues.some((i) => i.code === 'FIELD_REFERENCE_MISSING'));

  // Disallowed ordering operator on enum field
  const enumPolicy: PolicyDocument = {
    schemaVersion: POLICY_SCHEMA_VERSION,
    policyId: 'enum-check-v1',
    policyVersion: '1.0.0',
    title: 'Enum Check',
    description: 'Verifies enum operator checks',
    domain: 'synthetic',
    provenance: 'local_draft',
    sourceLabel: SYNTHETIC_POLICY_LABEL,
    fields: [
      {
        id: 'tier_level',
        label: 'Tier level',
        description: 'Synthetic tier',
        type: 'enum',
        enumValues: ['tier_a', 'tier_b'],
      },
    ],
    expression: {
      id: 'bad_enum_op',
      kind: 'comparison',
      fieldId: 'tier_level',
      operator: 'lt',
      value: { kind: 'enum', value: 'tier_a' },
    },
  };
  const enumReport = validatePolicyStructure(enumPolicy);
  assert.equal(enumReport.valid, false);
  assert.ok(enumReport.issues.some((i) => i.code === 'OPERATOR_TYPE_MISMATCH'));
});

test('exact decimal literal handling avoids floating-point loss and rejects malformed numbers', () => {
  assert.equal(isExactIntegerString('500000'), true);
  assert.equal(isExactIntegerString('0'), true);
  assert.equal(isExactIntegerString('500000.0'), false);
  assert.equal(isExactIntegerString('1e5'), false);

  assert.equal(isExactDecimalString('8.0'), true);
  assert.equal(isExactDecimalString('0.1'), true);
  assert.equal(isExactDecimalString('999999999999999999.0001'), true);
  assert.equal(isExactDecimalString('NaN'), false);
  assert.equal(isExactDecimalString('1e-3'), false);

  assert.equal(compareExactDecimals('8.0', '8.00'), 0);
  assert.equal(compareExactDecimals('999999999999999999.0001', '999999999999999999.0000'), 1);
  assert.equal(compareExactDecimals('7.999999999999999999', '8.0'), -1);
  assert.equal(compareExactDecimals('bad', '1.0'), null);

  // Confirm raw string "8.0" is preserved through export/import without coercion to "8".
  const json = serializePolicyExport(SCHOLARSHIP_BASIC_TEMPLATE);
  assert.ok(json.includes('"raw": "8.0"'));
  const imported = importPolicyJson(json);
  assert.equal(imported.ok, true);
  if (imported.ok && imported.policy.expression.kind === 'group') {
    const cgpaNode = imported.policy.expression.children[0];
    assert.equal(cgpaNode?.kind, 'comparison');
    if (cgpaNode?.kind === 'comparison' && cgpaNode.value.kind === 'decimal') {
      assert.equal(cgpaNode.value.raw, '8.0');
    }
  }
});

test('applicant case validation distinguishes MISSING from 0/false and preserves CONFLICTING assertions', () => {
  assert.equal(BASIC_SCHOLARSHIP_REFERENCE_CASES.length, 4);
  const expectedVerdicts = [
    FormalVerdict.ELIGIBLE,
    FormalVerdict.NOT_ELIGIBLE,
    FormalVerdict.UNDETERMINABLE,
    FormalVerdict.CONTRADICTORY,
  ];

  BASIC_SCHOLARSHIP_REFERENCE_CASES.forEach((refCase, idx) => {
    assert.equal(refCase.referenceExpectation?.verdict, expectedVerdicts[idx]);
    assert.equal(refCase.referenceExpectation?.label, HANDCRAFTED_EXPECTATION_LABEL);
    assert.equal(refCase.referenceExpectation?.applicable, true);
    const report = validateApplicantCase(SCHOLARSHIP_BASIC_TEMPLATE, refCase);
    assert.equal(
      report.valid,
      true,
      `Reference case ${refCase.caseId} failed: ${report.issues.map((i) => i.message).join('; ')}`,
    );
  });

  // Explicit zero is structurally valid KNOWN fact, not treated as MISSING.
  const zeroCase = cloneApplicantCase(BASIC_SCHOLARSHIP_REFERENCE_CASES[0]!);
  zeroCase.facts = [
    { fieldId: 'cgpa', state: 'KNOWN', assertions: [{ id: 'z1', value: '0' }] },
    { fieldId: 'annual_family_income', state: 'KNOWN', assertions: [{ id: 'z2', value: '0' }] },
  ];
  assert.equal(validateApplicantCase(SCHOLARSHIP_BASIC_TEMPLATE, zeroCase).valid, true);

  // Explicit false is structurally valid KNOWN Boolean fact.
  const falseBoolCase = cloneApplicantCase(BASIC_SCHOLARSHIP_REFERENCE_CASES[0]!);
  falseBoolCase.facts = [
    {
      fieldId: 'full_time_enrollment',
      state: 'KNOWN',
      assertions: [{ id: 'b1', value: 'false' }],
    },
    { fieldId: 'cgpa', state: 'KNOWN', assertions: [{ id: 'b2', value: '8.5' }] },
    { fieldId: 'annual_family_income', state: 'MISSING', assertions: [] },
    { fieldId: 'merit_exception', state: 'KNOWN', assertions: [{ id: 'b3', value: 'false' }] },
  ];
  assert.equal(validateApplicantCase(SCHOLARSHIP_CONDITIONAL_TEMPLATE, falseBoolCase).valid, true);

  // MISSING carrying an assertion is rejected.
  const badMissing = cloneApplicantCase(BASIC_SCHOLARSHIP_REFERENCE_CASES[2]!);
  badMissing.facts = [
    { fieldId: 'cgpa', state: 'KNOWN', assertions: [{ id: 'm1', value: '8.6' }] },
    { fieldId: 'annual_family_income', state: 'MISSING', assertions: [{ id: 'm2', value: '0' }] },
  ];
  const badMissingReport = validateApplicantCase(SCHOLARSHIP_BASIC_TEMPLATE, badMissing);
  assert.equal(badMissingReport.valid, false);
  assert.ok(badMissingReport.issues.some((i) => i.code === 'MISSING_WITH_ASSERTIONS'));

  // KNOWN with zero assertions is rejected.
  const emptyKnown = cloneApplicantCase(BASIC_SCHOLARSHIP_REFERENCE_CASES[0]!);
  emptyKnown.facts = [
    { fieldId: 'cgpa', state: 'KNOWN', assertions: [] },
    { fieldId: 'annual_family_income', state: 'KNOWN', assertions: [{ id: 'k1', value: '400000' }] },
  ];
  const emptyKnownReport = validateApplicantCase(SCHOLARSHIP_BASIC_TEMPLATE, emptyKnown);
  assert.equal(emptyKnownReport.valid, false);
  assert.ok(emptyKnownReport.issues.some((i) => i.code === 'KNOWN_ASSERTION_COUNT_INVALID'));

  // CONFLICTING Case D passes structural validation and preserves both conflicting values.
  const conflictingCase = BASIC_SCHOLARSHIP_REFERENCE_CASES[3]!;
  const conflictReport = validateApplicantCase(SCHOLARSHIP_BASIC_TEMPLATE, conflictingCase);
  assert.equal(conflictReport.valid, true);
  assert.ok(conflictReport.issues.some((i) => i.code === 'FACT_CONFLICTING_PRESERVED'));
  const incomeEntry = conflictingCase.facts.find((f) => f.fieldId === 'annual_family_income');
  assert.equal(incomeEntry?.state, 'CONFLICTING');
  assert.deepEqual(
    incomeEntry?.assertions.map((a) => a.value),
    ['400000', '700000'],
  );
});

test('applicant case export/import round trip invalidates imported reference expectations', () => {
  const caseD = BASIC_SCHOLARSHIP_REFERENCE_CASES[3]!;
  const exported = serializeApplicantCaseExport(caseD, '2026-12-23T00:00:00.000Z');
  const imported = importApplicantCaseJson(exported, SCHOLARSHIP_BASIC_TEMPLATE);
  assert.equal(imported.ok, true);
  if (!imported.ok) return;

  assert.equal(imported.applicantCase.provenance, 'imported_unverified');
  assert.equal(imported.applicantCase.referenceExpectation?.applicable, false);
  assert.ok(imported.applicantCase.referenceExpectation?.invalidatedReason);
  const incomeFact = imported.applicantCase.facts.find((f) => f.fieldId === 'annual_family_income');
  assert.equal(incomeFact?.state, 'CONFLICTING');
  assert.equal(incomeFact?.assertions.length, 2);
});

test('natural language rendering is deterministic and preserves exact semantics and conflict states', () => {
  const basicText = renderPolicyNaturalLanguage(SCHOLARSHIP_BASIC_TEMPLATE);
  assert.ok(basicText.includes('CGPA must be at least 8.0'));
  assert.ok(basicText.includes('Annual family income must not exceed ₹5,00,000'));
  assert.ok(basicText.includes('AND'));

  const conditionalText = renderPolicyNaturalLanguage(SCHOLARSHIP_CONDITIONAL_TEMPLATE);
  assert.ok(conditionalText.includes('Full-time enrollment must be true'));
  assert.ok(conditionalText.includes('OR'));
  assert.ok(conditionalText.includes('Merit exception must be true'));

  const missingText = renderApplicantCaseNaturalLanguage(
    SCHOLARSHIP_BASIC_TEMPLATE,
    BASIC_SCHOLARSHIP_REFERENCE_CASES[2]!,
  );
  assert.ok(missingText.includes('unavailable / not supplied (MISSING)'));

  const conflictText = renderApplicantCaseNaturalLanguage(
    SCHOLARSHIP_BASIC_TEMPLATE,
    BASIC_SCHOLARSHIP_REFERENCE_CASES[3]!,
  );
  assert.ok(conflictText.includes('CONFLICTING assertions'));
  assert.ok(conflictText.includes('₹4,00,000'));
  assert.ok(conflictText.includes('₹7,00,000'));
  assert.ok(conflictText.includes('Synthetic form'));
  assert.ok(conflictText.includes('Synthetic tax record'));
});

test('importPolicyJson rejects adversarial, malformed, oversized, and unsupported payloads', () => {
  assert.equal(importPolicyJson('').ok, false);
  assert.equal(importPolicyJson('{bad json').ok, false);
  assert.equal(importPolicyJson('[]').ok, false);

  // Prototype pollution attempts
  const protoPayload = JSON.stringify({
    schemaVersion: POLICY_SCHEMA_VERSION,
    policyId: 'proto-test',
    policyVersion: '1.0.0',
    title: 'Proto',
    domain: 'synthetic',
    fields: [],
  }).replace('{', '{"__proto__":{"polluted":true},');
  assert.equal(importPolicyJson(protoPayload).ok, false);

  const constructorPayload =
    '{"schemaVersion":"1.0.0-provisional","constructor":{},"policyId":"ctor-test"}';
  assert.equal(importPolicyJson(constructorPayload).ok, false);

  // Unsupported schema version
  const badVersion = serializePolicyExport(SCHOLARSHIP_BASIC_TEMPLATE).replaceAll(
    POLICY_SCHEMA_VERSION,
    '9.9.9-unknown',
  );
  assert.equal(importPolicyJson(badVersion).ok, false);

  // Unknown AST node kind
  const badKindPolicy = {
    ...clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE),
    expression: { id: 'evil', kind: 'eval_script', code: 'alert(1)' },
  };
  assert.equal(importPolicyJson(JSON.stringify(badKindPolicy)).ok, false);

  // Payload exceeding 256 KiB cap
  const oversized = ' '.repeat(POLICY_LIMITS.maxImportBytes + 10) + '{}';
  const sizeRes = importPolicyJson(oversized);
  assert.equal(sizeRes.ok, false);
  if (!sizeRes.ok) {
    assert.ok(sizeRes.errors[0]?.includes('256 KiB'));
  }
});

test('complexity limits reject excessive AST depth, node count, and field count', () => {
  // Build nested NOT chain exceeding maxAstDepth (6)
  let deepNode: ExpressionNode = {
    id: 'leaf_deep',
    kind: 'comparison',
    fieldId: 'cgpa',
    operator: 'gte',
    value: { kind: 'decimal', raw: '8.0' },
  };
  for (let i = 0; i < POLICY_LIMITS.maxAstDepth + 1; i += 1) {
    deepNode = { id: `not_${i}`, kind: 'not', child: deepNode };
  }
  assert.ok(getExpressionDepth(deepNode) > POLICY_LIMITS.maxAstDepth);
  const deepPolicy = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  deepPolicy.expression = deepNode;
  assert.ok(
    validatePolicyStructure(deepPolicy).issues.some((i) => i.code === 'AST_DEPTH_LIMIT_EXCEEDED'),
  );

  // Exceed maxAstNodes (64)
  const manyChildren: ExpressionNode[] = Array.from({ length: POLICY_LIMITS.maxAstNodes + 2 }, (_, i) => ({
    id: `c_${i}`,
    kind: 'comparison',
    fieldId: 'cgpa',
    operator: 'gte',
    value: { kind: 'decimal', raw: '8.0' },
  }));
  const widePolicy = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  widePolicy.expression = { id: 'wide_root', kind: 'group', operator: 'AND', children: manyChildren };
  assert.ok(countExpressionNodes(widePolicy.expression) > POLICY_LIMITS.maxAstNodes);
  assert.ok(
    validatePolicyStructure(widePolicy).issues.some((i) => i.code === 'AST_NODE_LIMIT_EXCEEDED'),
  );

  // Exceed maxFields (32)
  const tooManyFields = clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE);
  tooManyFields.fields = Array.from({ length: POLICY_LIMITS.maxFields + 1 }, (_, i) => ({
    id: `field_${i}`,
    label: `Field ${i}`,
    description: '',
    type: 'boolean' as const,
  }));
  assert.ok(
    validatePolicyStructure(tooManyFields).issues.some((i) => i.code === 'POLICY_TOO_MANY_FIELDS'),
  );
});

test('local draft storage protects immutable templates and recovers from corrupted or missing storage', () => {
  const unavailable = loadLocalPolicyDrafts(null);
  assert.deepEqual(unavailable.drafts, []);
  assert.ok(unavailable.warning);

  const corrupted = loadLocalPolicyDrafts(
    createMemoryStorage({ [POLICY_DRAFTS_STORAGE_KEY]: '{not valid json' }),
  );
  assert.deepEqual(corrupted.drafts, []);
  assert.ok(corrupted.warning);

  const storage = createMemoryStorage();
  const customDraft: PolicyDocument = {
    ...clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE),
    policyId: 'local-custom-1',
    title: 'Local Custom Policy',
    isImmutableTemplate: false,
    provenance: 'local_draft',
  };

  let drafts = upsertLocalDraft([], customDraft);
  assert.equal(drafts.length, 1);
  // Attempting to persist an immutable template directly is stripped out by saveLocalPolicyDrafts.
  const saveRes = saveLocalPolicyDrafts([...drafts, SCHOLARSHIP_BASIC_TEMPLATE], storage);
  assert.equal(saveRes.ok, true);

  const reloaded = loadLocalPolicyDrafts(storage);
  assert.equal(reloaded.drafts.length, 1);
  assert.equal(reloaded.drafts[0]?.policyId, 'local-custom-1');

  drafts = deleteLocalDraft(reloaded.drafts, 'local-custom-1');
  assert.equal(drafts.length, 0);
});

test('unconfigured API client never fabricates solver verification verdicts', async () => {
  const client = new FaultLineApiClient({ baseUrl: '' });
  const verifyRes = await client.verifyWithOracle(
    SCHOLARSHIP_BASIC_TEMPLATE,
    BASIC_SCHOLARSHIP_REFERENCE_CASES[0]!,
  );
  assert.equal(verifyRes.ok, false);
  assert.equal(verifyRes.provenance, DataProvenance.UNAVAILABLE);
  assert.equal(verifyRes.error.code, 'BACKEND_UNAVAILABLE');

  const validateRes = await client.validatePolicyRemote(SCHOLARSHIP_BASIC_TEMPLATE);
  assert.equal(validateRes.ok, false);
  assert.equal(validateRes.provenance, DataProvenance.UNAVAILABLE);
});
