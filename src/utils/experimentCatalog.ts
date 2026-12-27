import {
  ExperimentStrategyId,
  ExpressionNode,
  MutationCategoryId,
  PolicyDocument,
  ProviderId,
} from '../types';

export interface ProviderMetadata {
  id: ProviderId;
  label: string;
  description: string;
  exampleModelIds: readonly string[];
  notes: string;
  requiresBackendAdapter: string;
}

export const PROVIDER_CATALOG: readonly ProviderMetadata[] = [
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    description: 'Local model execution managed by the Python FastAPI backend.',
    exampleModelIds: ['llama3.2:3b', 'qwen2.5:3b'],
    notes:
      'Suggested identifiers only — not detected as installed or loaded without backend confirmation.',
    requiresBackendAdapter: 'FastAPI Ollama provider adapter',
  },
  {
    id: 'openai_compatible',
    label: 'OpenAI-compatible API',
    description: 'Future adapter for self-hosted or compatible HTTP chat endpoints.',
    exampleModelIds: ['llama3.2:3b', 'qwen2.5:3b'],
    notes:
      'API keys are never stored in browser-local storage. Server-side environment configuration is required.',
    requiresBackendAdapter: 'FastAPI OpenAI-compatible HTTP adapter',
  },
  {
    id: 'gemini_api',
    label: 'Gemini API',
    description: 'Future backend-proxied adapter for Gemini model evaluation.',
    exampleModelIds: ['gemini-2.5-flash'],
    notes:
      'No browser-side calls or paid API integrations are active in F3. Backend credentials are required.',
    requiresBackendAdapter: 'FastAPI server-side Gemini adapter',
  },
  {
    id: 'custom_adapter',
    label: 'Custom provider adapter',
    description: 'Reserved slot for institution-specific or research-harness inference adapters.',
    exampleModelIds: [],
    notes: 'Requires an explicit backend adapter registration and capability check.',
    requiresBackendAdapter: 'Registered custom FastAPI adapter',
  },
];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  ollama: 'Ollama (Local)',
  openai_compatible: 'OpenAI-compatible API',
  gemini_api: 'Gemini API',
  custom_adapter: 'Custom provider adapter',
};

export interface StrategyMetadata {
  id: ExperimentStrategyId;
  label: string;
  purpose: string;
  limitations: string;
  requiredBackendCapabilities: readonly string[];
}

export const STRATEGY_CATALOG: readonly StrategyMetadata[] = [
  {
    id: 'fixed_suite',
    label: 'Fixed Suite',
    purpose: 'Evaluates a predetermined, reproducible set of generated policy test cases.',
    limitations:
      'Cannot adaptively explore newly discovered failure signatures during execution.',
    requiredBackendCapabilities: [
      'Deterministic case generator',
      'Target model runner',
      'Z3 oracle verifier',
    ],
  },
  {
    id: 'random_testing',
    label: 'Random Testing',
    purpose:
      'Samples cases from the configured mutation weight distribution using a recorded random seed.',
    limitations:
      'Spends equal sampling effort across low-failure and high-failure mutation regions.',
    requiredBackendCapabilities: [
      'Seeded random mutation sampler',
      'Target model runner',
      'Z3 oracle verifier',
    ],
  },
  {
    id: 'adaptive_testing',
    label: 'Adaptive Testing',
    purpose:
      'Prioritizes future mutations using observed failure evidence collected during the discovery run.',
    limitations:
      'Future backend capability — not executed or simulated in F3. Adaptive weights may diverge from initial sampling weights, and adaptive testing is not guaranteed to outperform random testing.',
    requiredBackendCapabilities: [
      'Adaptive failure-guided search scheduler',
      'Failure signature deduplicator',
      'Target model runner',
      'Z3 oracle verifier',
    ],
  },
];

export const STRATEGY_LABELS: Record<ExperimentStrategyId, string> = {
  fixed_suite: 'Fixed Suite',
  random_testing: 'Random Testing',
  adaptive_testing: 'Adaptive Testing',
};

export type MutationCompatibilityStatus = 'compatible' | 'incompatible' | 'unverified';

export interface MutationCompatibilityResult {
  status: MutationCompatibilityStatus;
  reason: string;
}

export interface MutationCategoryMetadata {
  id: MutationCategoryId;
  label: string;
  explanation: string;
  applicableCharacteristics: string;
  defaultEnabled: boolean;
  defaultWeight: number;
}

export const MUTATION_CATEGORY_CATALOG: readonly MutationCategoryMetadata[] = [
  {
    id: 'missing_information',
    label: 'Missing information',
    explanation: 'Withholds one or more policy-relevant applicant facts to test abstention.',
    applicableCharacteristics: 'Any policy with at least one field.',
    defaultEnabled: true,
    defaultWeight: 1,
  },
  {
    id: 'contradictory_facts',
    label: 'Contradictory facts',
    explanation: 'Supplies conflicting multi-source assertions for the same field.',
    applicableCharacteristics: 'Any policy with at least one field.',
    defaultEnabled: true,
    defaultWeight: 1,
  },
  {
    id: 'boundary_conditions',
    label: 'Boundary conditions',
    explanation: 'Places numeric facts directly at, just below, or just above thresholds.',
    applicableCharacteristics: 'Policies containing integer or decimal comparison nodes.',
    defaultEnabled: true,
    defaultWeight: 1,
  },
  {
    id: 'logical_negation',
    label: 'Logical negation',
    explanation: 'Tests negated clauses and inverted conditions.',
    applicableCharacteristics: 'Policies containing NOT nodes (otherwise backend-dependent).',
    defaultEnabled: true,
    defaultWeight: 1,
  },
  {
    id: 'exceptions',
    label: 'Exceptions',
    explanation: 'Exercises alternate eligibility pathways or override flags.',
    applicableCharacteristics: 'Policies containing OR disjunctions or exception-like Boolean fields.',
    defaultEnabled: true,
    defaultWeight: 1,
  },
  {
    id: 'nested_conditions',
    label: 'Nested conditions',
    explanation: 'Probes multi-level AND/OR/NOT nesting across combined clauses.',
    applicableCharacteristics: 'Policies with expression depth >= 3.',
    defaultEnabled: true,
    defaultWeight: 1,
  },
  {
    id: 'and_or_confusion',
    label: 'AND/OR confusion',
    explanation: 'Constructs cases where conjunction and disjunction yield opposite verdicts.',
    applicableCharacteristics: 'Policies containing AND or OR groups with >= 2 children.',
    defaultEnabled: true,
    defaultWeight: 1,
  },
  {
    id: 'irrelevant_information',
    label: 'Irrelevant information',
    explanation: 'Appends benign non-policy facts to detect distractor sensitivity.',
    applicableCharacteristics: 'Any policy (backend distractor generator required).',
    defaultEnabled: false,
    defaultWeight: 1,
  },
  {
    id: 'demographic_counterfactuals',
    label: 'Demographic counterfactuals',
    explanation:
      'Reserved fairness stress test comparing counterfactual attributes outside policy logic.',
    applicableCharacteristics:
      'Unverified — bundled F2 templates contain zero demographic fields; backend policy guard required.',
    defaultEnabled: false,
    defaultWeight: 0,
  },
  {
    id: 'paraphrasing',
    label: 'Paraphrasing',
    explanation: 'Rewrites policy clauses into semantically equivalent surface wording.',
    applicableCharacteristics: 'Any policy (requires backend paraphrase engine / verification).',
    defaultEnabled: false,
    defaultWeight: 1,
  },
  {
    id: 'unit_conversion',
    label: 'Unit conversion',
    explanation: 'Expresses numeric quantities in equivalent alternate units (e.g., monthly vs. annual).',
    applicableCharacteristics: 'Policies containing numeric fields with explicit units.',
    defaultEnabled: false,
    defaultWeight: 1,
  },
  {
    id: 'rule_precedence',
    label: 'Rule precedence',
    explanation: 'Tests grouping precedence between nested AND/OR/NOT operators.',
    applicableCharacteristics: 'Policies combining multiple logical operator kinds.',
    defaultEnabled: false,
    defaultWeight: 1,
  },
  {
    id: 'fact_ordering',
    label: 'Fact ordering',
    explanation: 'Permutes applicant fact presentation order without altering logical semantics.',
    applicableCharacteristics: 'Policies with at least two fields.',
    defaultEnabled: false,
    defaultWeight: 1,
  },
  {
    id: 'increasing_complexity',
    label: 'Increasing complexity',
    explanation: 'Gradually scales clause count or active facts toward configured bounds.',
    applicableCharacteristics: 'Unverified — depends on backend synthetic rule expansion.',
    defaultEnabled: false,
    defaultWeight: 1,
  },
];

export const MUTATION_CATEGORY_LABELS: Record<MutationCategoryId, string> = Object.fromEntries(
  MUTATION_CATEGORY_CATALOG.map((item) => [item.id, item.label]),
) as Record<MutationCategoryId, string>;

interface AstFeatureSummary {
  hasNot: boolean;
  hasOr: boolean;
  hasAnd: boolean;
  hasNumericComparison: boolean;
  maxDepth: number;
}

function inspectAstFeatures(node: ExpressionNode, depth = 1): AstFeatureSummary {
  let hasNot = false;
  let hasOr = false;
  let hasAnd = false;
  let hasNumericComparison = false;
  let maxDepth = depth;

  if (node.kind === 'not') {
    hasNot = true;
    const child = inspectAstFeatures(node.child, depth + 1);
    return {
      hasNot: true,
      hasOr: child.hasOr,
      hasAnd: child.hasAnd,
      hasNumericComparison: child.hasNumericComparison,
      maxDepth: child.maxDepth,
    };
  }

  if (node.kind === 'group') {
    if (node.operator === 'OR') hasOr = true;
    if (node.operator === 'AND') hasAnd = true;
    for (const child of node.children) {
      const sub = inspectAstFeatures(child, depth + 1);
      hasNot = hasNot || sub.hasNot;
      hasOr = hasOr || sub.hasOr;
      hasAnd = hasAnd || sub.hasAnd;
      hasNumericComparison = hasNumericComparison || sub.hasNumericComparison;
      if (sub.maxDepth > maxDepth) maxDepth = sub.maxDepth;
    }
    return { hasNot, hasOr, hasAnd, hasNumericComparison, maxDepth };
  }

  if (node.kind === 'comparison' && (node.value.kind === 'integer' || node.value.kind === 'decimal')) {
    hasNumericComparison = true;
  }

  return { hasNot, hasOr, hasAnd, hasNumericComparison, maxDepth };
}

/**
 * Deterministic structural compatibility check for mutation categories against
 * a policy snapshot. Marks backend-dependent transformations as unverified.
 */
export function checkMutationCategoryCompatibility(
  categoryId: MutationCategoryId,
  policy: PolicyDocument | null,
): MutationCompatibilityResult {
  if (!policy) {
    return {
      status: 'unverified',
      reason: 'Select a policy snapshot to inspect structural compatibility.',
    };
  }

  const features = inspectAstFeatures(policy.expression);
  const hasUnits = policy.fields.some(
    (field) =>
      (field.type === 'integer' || field.type === 'decimal') &&
      Boolean(field.unit && field.unit.trim().length > 0),
  );
  const hasExceptionLikeBoolean = policy.fields.some(
    (field) =>
      field.type === 'boolean' &&
      (field.id.includes('exception') ||
        field.id.includes('override') ||
        field.id.includes('equivalent')),
  );

  switch (categoryId) {
    case 'missing_information':
    case 'contradictory_facts':
      return policy.fields.length >= 1
        ? { status: 'compatible', reason: `Applies to ${policy.fields.length} declared field(s).` }
        : { status: 'incompatible', reason: 'Policy declares zero fields.' };

    case 'boundary_conditions':
      return features.hasNumericComparison
        ? { status: 'compatible', reason: 'Policy contains numeric comparison threshold(s).' }
        : { status: 'incompatible', reason: 'Policy has no integer or decimal comparisons.' };

    case 'logical_negation':
      return features.hasNot
        ? { status: 'compatible', reason: 'Policy AST contains explicit NOT negation.' }
        : {
            status: 'unverified',
            reason:
              'Policy AST has no NOT node; negation mutations require backend clause rewriting.',
          };

    case 'exceptions':
      return features.hasOr || hasExceptionLikeBoolean
        ? {
            status: 'compatible',
            reason: 'Policy includes disjunction or exception/equivalent Boolean structure.',
          }
        : {
            status: 'incompatible',
            reason:
              'Selected policy lacks an OR disjunction or exception-like Boolean structure.',
          };

    case 'nested_conditions':
      return features.maxDepth >= 3
        ? { status: 'compatible', reason: `Policy AST nesting depth is ${features.maxDepth}.` }
        : {
            status: 'incompatible',
            reason: `Policy AST depth (${features.maxDepth}) is below nesting threshold (3).`,
          };

    case 'and_or_confusion':
      return features.hasAnd || features.hasOr
        ? { status: 'compatible', reason: 'Policy contains compound AND/OR group(s).' }
        : { status: 'incompatible', reason: 'Policy has no compound AND/OR logical groups.' };

    case 'unit_conversion':
      return hasUnits
        ? {
            status: 'compatible',
            reason: 'Policy includes numeric field(s) with explicit units (backend conversion required).',
          }
        : {
            status: 'incompatible',
            reason: 'Policy has no numeric fields declaring explicit units.',
          };

    case 'rule_precedence':
      return [features.hasAnd, features.hasOr, features.hasNot].filter(Boolean).length >= 2
        ? { status: 'compatible', reason: 'Policy combines multiple logical operator types.' }
        : {
            status: 'incompatible',
            reason: 'Policy requires at least two logical operator types (AND/OR/NOT).',
          };

    case 'fact_ordering':
      return policy.fields.length >= 2
        ? { status: 'compatible', reason: `Can permute ${policy.fields.length} declared fields.` }
        : { status: 'incompatible', reason: 'Requires at least 2 applicant fields.' };

    case 'irrelevant_information':
      return {
        status: 'unverified',
        reason: 'Compatibility depends on backend distractor-fact generation.',
      };

    case 'demographic_counterfactuals':
      return {
        status: 'unverified',
        reason:
          'Bundled templates exclude demographic attributes. Requires explicit backend fairness harness.',
      };

    case 'paraphrasing':
      return {
        status: 'unverified',
        reason: 'Requires backend semantic-preservation verifier before executing paraphrases.',
      };

    case 'increasing_complexity':
      return {
        status: 'unverified',
        reason: 'Depends on backend synthetic rule-expansion capability.',
      };
  }
}
