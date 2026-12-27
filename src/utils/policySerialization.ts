import {
  ApplicantCase,
  ApplicantCaseExportEnvelope,
  ApplicantFactEntry,
  ComparisonOperator,
  ExpressionNode,
  FactAssertion,
  FactState,
  FormalVerdict,
  POLICY_LIMITS,
  POLICY_SCHEMA_VERSION,
  PolicyDocument,
  PolicyExportEnvelope,
  PolicyField,
  PolicyFieldType,
  PolicyLiteral,
} from '../types';
import { validateApplicantCase, validatePolicyStructure } from './policyValidation';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_FIELD_TYPES = new Set<PolicyFieldType>(['boolean', 'integer', 'decimal', 'enum']);
const ALLOWED_COMP_OPS = new Set<ComparisonOperator>(['eq', 'neq', 'gt', 'gte', 'lt', 'lte']);
const ALLOWED_FACT_STATES = new Set<FactState>(['KNOWN', 'MISSING', 'CONFLICTING']);
const ALLOWED_VERDICTS = new Set<string>(Object.values(FormalVerdict));

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function hasForbiddenKeys(raw: unknown, depth = 0): boolean {
  if (depth > 20 || raw === null || typeof raw !== 'object') {
    return false;
  }
  if (Array.isArray(raw)) {
    return raw.some((item) => hasForbiddenKeys(item, depth + 1));
  }
  for (const key of Object.keys(raw as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenKeys((raw as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function parseJsonSafely(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const bytes = getUtf8ByteLength(text);
  if (bytes > POLICY_LIMITS.maxImportBytes) {
    return {
      ok: false,
      error: `Import size (${bytes} bytes) exceeds maximum allowed limit of ${POLICY_LIMITS.maxImportBytes} bytes (256 KiB).`,
    };
  }

  if (!text.trim()) {
    return { ok: false, error: 'Import payload is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text, (key, value) => {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new Error(`Forbidden object key "${key}" rejected.`);
      }
      return value;
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Malformed JSON syntax.';
    return { ok: false, error: `Invalid JSON: ${message}` };
  }

  if (hasForbiddenKeys(parsed)) {
    return { ok: false, error: 'Forbidden prototype-related key detected and rejected.' };
  }

  return { ok: true, value: parsed };
}

function parseLiteral(raw: unknown): { ok: true; literal: PolicyLiteral } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Literal must be an object.' };
  }
  if (raw.kind === 'boolean' && typeof raw.value === 'boolean') {
    return { ok: true, literal: { kind: 'boolean', value: raw.value } };
  }
  if (raw.kind === 'integer' && typeof raw.raw === 'string') {
    return { ok: true, literal: { kind: 'integer', raw: raw.raw } };
  }
  if (raw.kind === 'decimal' && typeof raw.raw === 'string') {
    return { ok: true, literal: { kind: 'decimal', raw: raw.raw } };
  }
  if (raw.kind === 'enum' && typeof raw.value === 'string') {
    return { ok: true, literal: { kind: 'enum', value: raw.value } };
  }
  return { ok: false, error: `Unsupported literal kind "${String(raw.kind)}".` };
}

function parseExpressionNode(
  raw: unknown,
  depth = 1,
): { ok: true; node: ExpressionNode } | { ok: false; error: string } {
  if (depth > POLICY_LIMITS.maxAstDepth + 2) {
    return {
      ok: false,
      error: `Expression nesting exceeds import safety depth (${POLICY_LIMITS.maxAstDepth}).`,
    };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Expression node must be an object.' };
  }
  if (typeof raw.id !== 'string' || !raw.id.trim()) {
    return { ok: false, error: 'Expression node must have a non-empty string id.' };
  }

  if (raw.kind === 'group') {
    if (raw.operator !== 'AND' && raw.operator !== 'OR') {
      return { ok: false, error: `Unsupported group operator "${String(raw.operator)}".` };
    }
    if (!Array.isArray(raw.children)) {
      return { ok: false, error: 'Group node children must be an array.' };
    }
    const children: ExpressionNode[] = [];
    for (const childRaw of raw.children) {
      const childRes = parseExpressionNode(childRaw, depth + 1);
      if (!childRes.ok) {
        return childRes;
      }
      children.push(childRes.node);
    }
    return {
      ok: true,
      node: {
        id: raw.id,
        kind: 'group',
        operator: raw.operator,
        children,
      },
    };
  }

  if (raw.kind === 'not') {
    const childRes = parseExpressionNode(raw.child, depth + 1);
    if (!childRes.ok) {
      return { ok: false, error: `Invalid NOT child: ${childRes.error}` };
    }
    return {
      ok: true,
      node: {
        id: raw.id,
        kind: 'not',
        child: childRes.node,
      },
    };
  }

  if (raw.kind === 'boolean_predicate') {
    if (typeof raw.fieldId !== 'string' || typeof raw.expected !== 'boolean') {
      return { ok: false, error: 'boolean_predicate requires string fieldId and boolean expected.' };
    }
    return {
      ok: true,
      node: {
        id: raw.id,
        kind: 'boolean_predicate',
        fieldId: raw.fieldId,
        expected: raw.expected,
      },
    };
  }

  if (raw.kind === 'comparison') {
    if (typeof raw.fieldId !== 'string') {
      return { ok: false, error: 'comparison requires string fieldId.' };
    }
    if (typeof raw.operator !== 'string' || !ALLOWED_COMP_OPS.has(raw.operator as ComparisonOperator)) {
      return { ok: false, error: `Unsupported comparison operator "${String(raw.operator)}".` };
    }
    const litRes = parseLiteral(raw.value);
    if (!litRes.ok) {
      return litRes;
    }
    return {
      ok: true,
      node: {
        id: raw.id,
        kind: 'comparison',
        fieldId: raw.fieldId,
        operator: raw.operator as ComparisonOperator,
        value: litRes.literal,
      },
    };
  }

  return { ok: false, error: `Unsupported expression node kind "${String(raw.kind)}".` };
}

function parseField(raw: unknown): { ok: true; field: PolicyField } | { ok: false; error: string } {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Field definition must be an object.' };
  }
  if (typeof raw.id !== 'string' || typeof raw.label !== 'string') {
    return { ok: false, error: 'Field definition requires string id and label.' };
  }
  if (typeof raw.type !== 'string' || !ALLOWED_FIELD_TYPES.has(raw.type as PolicyFieldType)) {
    return { ok: false, error: `Unsupported field type "${String(raw.type)}".` };
  }
  const field: PolicyField = {
    id: raw.id,
    label: raw.label,
    description: typeof raw.description === 'string' ? raw.description : '',
    type: raw.type as PolicyFieldType,
  };
  if (typeof raw.unit === 'string' && raw.unit.trim()) {
    field.unit = raw.unit;
  }
  if (typeof raw.min === 'string' && raw.min.trim()) {
    field.min = raw.min;
  }
  if (typeof raw.max === 'string' && raw.max.trim()) {
    field.max = raw.max;
  }
  if (Array.isArray(raw.enumValues)) {
    if (!raw.enumValues.every((item) => typeof item === 'string')) {
      return { ok: false, error: `enumValues on field "${raw.id}" must contain strings only.` };
    }
    if (raw.enumValues.length > POLICY_LIMITS.maxEnumValues) {
      return {
        ok: false,
        error: `Field "${raw.id}" exceeds maximum enumValues limit (${POLICY_LIMITS.maxEnumValues}).`,
      };
    }
    field.enumValues = [...raw.enumValues];
  }
  return { ok: true, field };
}

export function serializePolicyExport(
  policy: PolicyDocument,
  exportedAtIso = new Date().toISOString(),
): string {
  const cleanPolicy: PolicyDocument = {
    schemaVersion: policy.schemaVersion,
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
    title: policy.title,
    description: policy.description,
    domain: policy.domain,
    fields: policy.fields,
    expression: policy.expression,
    provenance: policy.provenance,
    sourceLabel: policy.sourceLabel,
    ...(policy.researchNotes ? { researchNotes: policy.researchNotes } : {}),
    ...(policy.updatedAtIso ? { updatedAtIso: policy.updatedAtIso } : {}),
  };

  const envelope: PolicyExportEnvelope = {
    envelopeType: 'faultline_policy',
    schemaVersion: POLICY_SCHEMA_VERSION,
    exportedAtIso,
    policy: cleanPolicy,
  };
  return JSON.stringify(envelope, null, 2);
}

export function serializeApplicantCaseExport(
  applicantCase: ApplicantCase,
  exportedAtIso = new Date().toISOString(),
): string {
  const envelope: ApplicantCaseExportEnvelope = {
    envelopeType: 'faultline_applicant_case',
    schemaVersion: POLICY_SCHEMA_VERSION,
    exportedAtIso,
    applicantCase,
  };
  return JSON.stringify(envelope, null, 2);
}

export type PolicyImportResult =
  | { ok: true; policy: PolicyDocument }
  | { ok: false; errors: string[] };

/**
 * Safely parses and validates untrusted JSON as a PolicyDocument.
 * Never evaluates code, enforces 256 KiB cap, rejects unknown schema versions
 * and node kinds, and preserves provenance honestly as imported_unverified.
 */
export function importPolicyJson(rawText: string): PolicyImportResult {
  const parsed = parseJsonSafely(rawText);
  if (!parsed.ok) {
    return { ok: false, errors: [parsed.error] };
  }

  const root = parsed.value;
  if (!isPlainObject(root)) {
    return { ok: false, errors: ['Root JSON payload must be an object.'] };
  }

  let candidate: Record<string, unknown>;
  if (root.envelopeType === 'faultline_policy') {
    if (root.schemaVersion !== POLICY_SCHEMA_VERSION) {
      return {
        ok: false,
        errors: [
          `Unsupported envelope schemaVersion "${String(root.schemaVersion)}". Expected "${POLICY_SCHEMA_VERSION}".`,
        ],
      };
    }
    if (!isPlainObject(root.policy)) {
      return { ok: false, errors: ['Export envelope is missing the "policy" object.'] };
    }
    candidate = root.policy;
  } else if (root.envelopeType !== undefined) {
    return {
      ok: false,
      errors: [`Unexpected envelopeType "${String(root.envelopeType)}". Expected "faultline_policy".`],
    };
  } else {
    candidate = root;
  }

  if (candidate.schemaVersion !== POLICY_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        `Unsupported policy schemaVersion "${String(candidate.schemaVersion)}". Expected "${POLICY_SCHEMA_VERSION}".`,
      ],
    };
  }

  if (
    typeof candidate.policyId !== 'string' ||
    typeof candidate.policyVersion !== 'string' ||
    typeof candidate.title !== 'string' ||
    typeof candidate.domain !== 'string'
  ) {
    return {
      ok: false,
      errors: ['Policy requires string policyId, policyVersion, title, and domain.'],
    };
  }

  if (!Array.isArray(candidate.fields)) {
    return { ok: false, errors: ['Policy fields must be an array.'] };
  }
  if (candidate.fields.length > POLICY_LIMITS.maxFields) {
    return {
      ok: false,
      errors: [`Policy exceeds maximum field count (${POLICY_LIMITS.maxFields}).`],
    };
  }

  const fields: PolicyField[] = [];
  for (const fieldRaw of candidate.fields) {
    const fieldRes = parseField(fieldRaw);
    if (!fieldRes.ok) {
      return { ok: false, errors: [fieldRes.error] };
    }
    fields.push(fieldRes.field);
  }

  const exprRes = parseExpressionNode(candidate.expression, 1);
  if (!exprRes.ok) {
    return { ok: false, errors: [exprRes.error] };
  }

  const importedPolicy: PolicyDocument = {
    schemaVersion: POLICY_SCHEMA_VERSION,
    policyId: candidate.policyId.trim(),
    policyVersion: candidate.policyVersion.trim(),
    title: candidate.title.trim(),
    description: typeof candidate.description === 'string' ? candidate.description : '',
    domain: candidate.domain.trim(),
    fields,
    expression: exprRes.node,
    provenance: 'imported_unverified',
    sourceLabel:
      typeof candidate.sourceLabel === 'string' && candidate.sourceLabel.trim()
        ? `Imported JSON (origin: ${candidate.sourceLabel.trim()}) — not solver-verified`
        : 'Imported JSON — not solver-verified',
    ...(typeof candidate.researchNotes === 'string'
      ? { researchNotes: candidate.researchNotes }
      : {}),
    isImmutableTemplate: false,
    updatedAtIso: new Date().toISOString(),
  };

  const validation = validatePolicyStructure(importedPolicy);
  if (!validation.valid) {
    return {
      ok: false,
      errors: validation.issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => `[${issue.code}] ${issue.message}`),
    };
  }

  return { ok: true, policy: importedPolicy };
}

export type ApplicantCaseImportResult =
  | { ok: true; applicantCase: ApplicantCase }
  | { ok: false; errors: string[] };

export function importApplicantCaseJson(
  rawText: string,
  activePolicy: PolicyDocument,
): ApplicantCaseImportResult {
  const parsed = parseJsonSafely(rawText);
  if (!parsed.ok) {
    return { ok: false, errors: [parsed.error] };
  }

  const root = parsed.value;
  if (!isPlainObject(root)) {
    return { ok: false, errors: ['Root JSON payload must be an object.'] };
  }

  let candidate: Record<string, unknown>;
  if (root.envelopeType === 'faultline_applicant_case') {
    if (root.schemaVersion !== POLICY_SCHEMA_VERSION) {
      return {
        ok: false,
        errors: [
          `Unsupported envelope schemaVersion "${String(root.schemaVersion)}". Expected "${POLICY_SCHEMA_VERSION}".`,
        ],
      };
    }
    if (!isPlainObject(root.applicantCase)) {
      return { ok: false, errors: ['Export envelope is missing the "applicantCase" object.'] };
    }
    candidate = root.applicantCase;
  } else {
    candidate = root;
  }

  if (candidate.schemaVersion !== POLICY_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [`Unsupported applicant case schemaVersion "${String(candidate.schemaVersion)}".`],
    };
  }

  if (typeof candidate.caseId !== 'string' || typeof candidate.label !== 'string') {
    return { ok: false, errors: ['Applicant case requires string caseId and label.'] };
  }

  if (!Array.isArray(candidate.facts)) {
    return { ok: false, errors: ['Applicant case facts must be an array.'] };
  }

  const facts: ApplicantFactEntry[] = [];
  for (const factRaw of candidate.facts) {
    if (!isPlainObject(factRaw)) {
      return { ok: false, errors: ['Each fact entry must be an object.'] };
    }
    if (typeof factRaw.fieldId !== 'string') {
      return { ok: false, errors: ['Fact entry requires string fieldId.'] };
    }
    if (typeof factRaw.state !== 'string' || !ALLOWED_FACT_STATES.has(factRaw.state as FactState)) {
      return { ok: false, errors: [`Unsupported fact state "${String(factRaw.state)}".`] };
    }
    if (!Array.isArray(factRaw.assertions)) {
      return { ok: false, errors: [`Fact "${factRaw.fieldId}" assertions must be an array.`] };
    }
    const assertions: FactAssertion[] = [];
    for (const aRaw of factRaw.assertions) {
      if (!isPlainObject(aRaw) || typeof aRaw.id !== 'string' || typeof aRaw.value !== 'string') {
        return { ok: false, errors: ['Each assertion requires string id and value.'] };
      }
      assertions.push({
        id: aRaw.id,
        value: aRaw.value,
        ...(typeof aRaw.sourceLabel === 'string' ? { sourceLabel: aRaw.sourceLabel } : {}),
      });
    }
    facts.push({
      fieldId: factRaw.fieldId,
      state: factRaw.state as FactState,
      assertions,
    });
  }

  const importedCase: ApplicantCase = {
    schemaVersion: POLICY_SCHEMA_VERSION,
    caseId: candidate.caseId.trim(),
    policyId: typeof candidate.policyId === 'string' ? candidate.policyId : activePolicy.policyId,
    policyVersion:
      typeof candidate.policyVersion === 'string'
        ? candidate.policyVersion
        : activePolicy.policyVersion,
    label: candidate.label.trim(),
    description: typeof candidate.description === 'string' ? candidate.description : '',
    facts,
    provenance: 'imported_unverified',
  };

  if (isPlainObject(candidate.referenceExpectation)) {
    const verdict = candidate.referenceExpectation.verdict;
    if (typeof verdict === 'string' && ALLOWED_VERDICTS.has(verdict)) {
      importedCase.referenceExpectation = {
        verdict: verdict as FormalVerdict,
        label: 'Imported expectation — not solver-verified',
        applicable: false,
        invalidatedReason: 'Imported cases require manual review before treating expectations as applicable.',
      };
    }
  }

  const validation = validateApplicantCase(activePolicy, importedCase);
  if (!validation.valid) {
    return {
      ok: false,
      errors: validation.issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => `[${issue.code}] ${issue.message}`),
    };
  }

  return { ok: true, applicantCase: importedCase };
}
