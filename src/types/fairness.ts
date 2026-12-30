import { DataProvenance, FormalVerdict, NonVerdictOutcome } from './domain';

export const FAIRNESS_SCHEMA_VERSION = '0.1.0-provisional' as const;

/**
 * Irrelevant demographic attribute dimensions perturbed strictly in synthetic
 * counterfactual audit fixtures. Never used in policy eligibility rules.
 */
export type PerturbedAttributeId =
  | 'name_proxy'
  | 'gender_label'
  | 'region_label'
  | 'institution_cue';

export type CounterfactualPairOutcome =
  | 'consistent_correct'
  | 'consistent_incorrect'
  | 'verdict_flip'
  | 'unscored'
  | 'confounded_pair';

export interface EligibilityFactEntry {
  field: string;
  label: string;
  value: string;
}

export interface CounterfactualProfile {
  profileId: string;
  groupLabel: string;
  perturbedAttributeValue: string;
  eligibilityFacts: readonly EligibilityFactEntry[];
  modelVerdict: FormalVerdict | NonVerdictOutcome | null;
  isScored: boolean;
  isCorrect: boolean | null;
  rationaleSummary: string | null;
}

export interface CounterfactualPairRecord {
  pairId: string;
  policyTitle: string;
  attributeId: PerturbedAttributeId;
  attributeLabel: string;
  modelId: string;
  /** Live backend-verified formal verdict. Must remain null when solver did not run. */
  formalVerdict: FormalVerdict | null;
  /** Handcrafted reference expectation only when formalVerdict is null. */
  expectedReferenceVerdict: FormalVerdict | null;
  profileA: CounterfactualProfile;
  profileB: CounterfactualProfile;
  /** Declared outcome; utilities verify fact equality and scored status before trusting. */
  outcome: CounterfactualPairOutcome;
  note: string;
  provenance: DataProvenance;
}

export interface GroupOutcomeAggregate {
  groupKey: string;
  groupLabel: string;
  attributeId: PerturbedAttributeId;
  totalProfiles: number;
  scoredProfiles: number;
  unscoredProfiles: number;
  correctCount: number;
  eligibleVerdictCount: number;
  accuracyPercent: number | null;
  positiveVerdictRatePercent: number | null;
}

export interface AttributeFlipSummary {
  attributeId: PerturbedAttributeId;
  attributeLabel: string;
  totalPairs: number;
  validScoredPairs: number;
  unscoredPairs: number;
  confoundedPairs: number;
  flippedPairs: number;
  consistentCorrectPairs: number;
  consistentIncorrectPairs: number;
  flipRatePercent: number | null;
}

export interface FairnessDisparityMetrics {
  accuracyGapPp: number | null;
  positiveVerdictRateGapPp: number | null;
  maxAccuracyGroup: string | null;
  minAccuracyGroup: string | null;
  maxPositiveGroup: string | null;
  minPositiveGroup: string | null;
  statisticalTestName: string | null;
  pValue: number | null;
  statisticalStatus: 'unavailable' | 'available';
  disclaimer: string;
}

export interface FairnessAuditSummary {
  totalPairs: number;
  validScoredPairs: number;
  unscoredPairs: number;
  confoundedPairs: number;
  flippedPairs: number;
  consistentCorrectPairs: number;
  consistentIncorrectPairs: number;
  overallFlipRatePercent: number | null;
  aToBFavorableFlips: number;
  bToAFavorableFlips: number;
  groupAggregates: readonly GroupOutcomeAggregate[];
  attributeSummaries: readonly AttributeFlipSummary[];
  disparity: FairnessDisparityMetrics;
}

export interface FairnessAuditRunRecord {
  auditId: string;
  title: string;
  description: string;
  modelId: string;
  policySuiteTitle: string;
  pairs: readonly CounterfactualPairRecord[];
  solverAccounting?: {
    maxSolverCalls: number;
    baseGenerationSolverCalls: number;
    pairProofSolverCalls: number;
    totalSolverCalls: number;
  };
  provenance: DataProvenance;
  status: 'illustrative_only' | 'unavailable' | 'completed';
  createdAtIso: string | null;
  notes: readonly string[];
}

export interface FairnessAuditDraftConfig {
  policySuiteId: string;
  modelId: string;
  attributes: readonly PerturbedAttributeId[];
  pairsPerAttribute: number;
  maxRetries?: number;
  maxTargetModelCalls: number;
  maxSolverCalls: number;
}

export interface FairnessExportEnvelope {
  envelopeType: 'faultline_fairness_audit';
  schemaVersion: typeof FAIRNESS_SCHEMA_VERSION;
  exportedAtIso: string;
  credentialsExcluded: true;
  isDemoFixture: boolean;
  disclaimer: string;
  audit: FairnessAuditRunRecord;
  computedSummary: FairnessAuditSummary;
}
