import { FormalVerdict } from './domain';

export const POLICY_SCHEMA_VERSION = '1.0.0-provisional' as const;

export const POLICY_LIMITS = {
  maxImportBytes: 256 * 1024, // 256 KiB
  maxAstDepth: 6,
  maxAstNodes: 64,
  maxFields: 32,
  maxEnumValues: 32,
  maxAssertionsPerField: 12,
} as const;

export type PolicyFieldType = 'boolean' | 'integer' | 'decimal' | 'enum';

export type LogicalGroupOperator = 'AND' | 'OR';

export type ComparisonOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte';

export type PolicyProvenance =
  | 'synthetic_template'
  | 'local_draft'
  | 'imported_unverified';

export interface PolicyField {
  id: string;
  label: string;
  description: string;
  type: PolicyFieldType;
  unit?: string;
  /** Exact decimal/integer string to avoid JS floating-point ambiguity. */
  min?: string;
  /** Exact decimal/integer string to avoid JS floating-point ambiguity. */
  max?: string;
  enumValues?: readonly string[];
}

export type PolicyLiteral =
  | { kind: 'boolean'; value: boolean }
  | { kind: 'integer'; raw: string }
  | { kind: 'decimal'; raw: string }
  | { kind: 'enum'; value: string };

export interface GroupExpressionNode {
  id: string;
  kind: 'group';
  operator: LogicalGroupOperator;
  children: readonly ExpressionNode[];
}

export interface NotExpressionNode {
  id: string;
  kind: 'not';
  child: ExpressionNode;
}

export interface ComparisonExpressionNode {
  id: string;
  kind: 'comparison';
  fieldId: string;
  operator: ComparisonOperator;
  value: PolicyLiteral;
}

export interface BooleanPredicateNode {
  id: string;
  kind: 'boolean_predicate';
  fieldId: string;
  expected: boolean;
}

export type ExpressionNode =
  | GroupExpressionNode
  | NotExpressionNode
  | ComparisonExpressionNode
  | BooleanPredicateNode;

export interface PolicyDocument {
  schemaVersion: string;
  policyId: string;
  policyVersion: string;
  title: string;
  description: string;
  domain: string;
  fields: readonly PolicyField[];
  expression: ExpressionNode;
  provenance: PolicyProvenance;
  sourceLabel: string;
  researchNotes?: string;
  isImmutableTemplate?: boolean;
  updatedAtIso?: string;
}

export type FactState = 'KNOWN' | 'MISSING' | 'CONFLICTING';

export interface FactAssertion {
  id: string;
  /** Canonical raw string representation; never silently coerced to 0/false. */
  value: string;
  sourceLabel?: string;
}

export interface ApplicantFactEntry {
  fieldId: string;
  state: FactState;
  assertions: readonly FactAssertion[];
}

export interface ReferenceCaseExpectation {
  verdict: FormalVerdict;
  label: string;
  /** Set false when the user edits the reference case or underlying policy. */
  applicable: boolean;
  invalidatedReason?: string;
}

export interface ApplicantCase {
  schemaVersion: string;
  caseId: string;
  policyId: string;
  policyVersion: string;
  label: string;
  description: string;
  facts: readonly ApplicantFactEntry[];
  provenance: 'handcrafted_reference' | 'local_draft' | 'imported_unverified';
  referenceExpectation?: ReferenceCaseExpectation;
}

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  targetKind: 'policy' | 'field' | 'node' | 'fact' | 'assertion';
  targetId?: string;
  suggestion?: string;
}

export interface ValidationReport {
  valid: boolean;
  errorCount: number;
  warningCount: number;
  statusLabel: string;
  issues: readonly ValidationIssue[];
}

export interface PolicyExportEnvelope {
  envelopeType: 'faultline_policy';
  schemaVersion: string;
  exportedAtIso: string;
  policy: PolicyDocument;
}

export interface ApplicantCaseExportEnvelope {
  envelopeType: 'faultline_applicant_case';
  schemaVersion: string;
  exportedAtIso: string;
  applicantCase: ApplicantCase;
}

export interface OracleVerifyRequest {
  schemaVersion: string;
  policy: PolicyDocument;
  applicantCase: ApplicantCase;
}

export interface OracleVerifyResponse {
  status: 'verdict' | 'timeout' | 'unknown' | 'error';
  verdict?: FormalVerdict;
  solverExpression?: string;
  unsatCore?: readonly string[];
  witnesses?: readonly Record<string, string>[];
  message?: string;
}
