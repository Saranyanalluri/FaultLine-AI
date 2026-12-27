import { NavigationGroup, NavigationGroupId, NavigationItem } from '../types';

export const NAVIGATION_ITEMS: readonly NavigationItem[] = [
  {
    id: 'command-center',
    label: 'Command Center',
    path: '/',
    group: NavigationGroupId.OVERVIEW,
    groupLabel: 'OVERVIEW',
    description:
      'Laboratory overview, verification pipeline architecture, and backend connectivity state.',
    plannedPhase: 'F0 Foundation',
    icon: 'layout-dashboard',
    keywords: ['home', 'overview', 'dashboard', 'pipeline', 'status', 'verdicts'],
  },
  {
    id: 'policy-studio',
    label: 'Policy Studio',
    path: '/policies',
    group: NavigationGroupId.DISCOVERY,
    groupLabel: 'DISCOVERY',
    description:
      'Author, inspect, and formalize scholarship and institutional policy rules for Z3 SMT encoding.',
    plannedPhase: 'F1',
    icon: 'file-code-2',
    keywords: ['rules', 'scholarship', 'constraints', 'smt', 'specification', 'author'],
  },
  {
    id: 'stress-test',
    label: 'Stress Test Lab',
    path: '/stress-test',
    group: NavigationGroupId.DISCOVERY,
    groupLabel: 'DISCOVERY',
    description:
      'Generate boundary, adversarial, and multi-condition cases to evaluate language model decisions.',
    plannedPhase: 'F2',
    icon: 'flask-conical',
    keywords: ['cases', 'evaluation', 'ollama', 'generation', 'boundary', 'benchmark'],
  },
  {
    id: 'failure-explorer',
    label: 'Failure Explorer',
    path: '/failures',
    group: NavigationGroupId.DISCOVERY,
    groupLabel: 'DISCOVERY',
    description:
      'Inspect mismatches between language model decisions and formal Z3 ground-truth verdicts.',
    plannedPhase: 'F3',
    icon: 'bug',
    keywords: ['mismatches', 'errors', 'counterexamples', 'taxonomy', 'disagreements'],
  },
  {
    id: 'proof-inspector',
    label: 'Proof Inspector',
    path: '/proofs',
    group: NavigationGroupId.DISCOVERY,
    groupLabel: 'DISCOVERY',
    description:
      'Examine Z3 satisfiability traces, unsat cores, variable assignments, and solver termination states.',
    plannedPhase: 'F3',
    icon: 'shield-check',
    keywords: ['z3', 'smt', 'unsat core', 'satisfiability', 'evidence', 'formal proof'],
  },
  {
    id: 'adaptive-arena',
    label: 'Adaptive Arena',
    path: '/adaptive',
    group: NavigationGroupId.ANALYSIS,
    groupLabel: 'ANALYSIS',
    description:
      'Run iterative search loops that adaptively target regions where model reasoning breaks down.',
    plannedPhase: 'F4',
    icon: 'swords',
    keywords: ['red team', 'search', 'iterative', 'discovery', 'adversarial'],
  },
  {
    id: 'failure-minimizer',
    label: 'Failure Minimizer',
    path: '/minimizer',
    group: NavigationGroupId.ANALYSIS,
    groupLabel: 'ANALYSIS',
    description:
      'Reduce failing cases to minimal distinguishing feature sets while preserving the failure.',
    plannedPhase: 'F5',
    icon: 'minimize-2',
    keywords: ['delta debugging', 'minimal', 'reduction', 'root cause', 'ablation'],
  },
  {
    id: 'correction-lab',
    label: 'Correction Lab',
    path: '/correction',
    group: NavigationGroupId.ANALYSIS,
    groupLabel: 'ANALYSIS',
    description:
      'Construct verified corrective guidance from formal proofs and re-evaluate model responses.',
    plannedPhase: 'F6',
    icon: 'wrench',
    keywords: ['repair', 'guidance', 'prompt', 'remediation', 're-test'],
  },
  {
    id: 'transfer-analysis',
    label: 'Transfer Analysis',
    path: '/transfer',
    group: NavigationGroupId.ANALYSIS,
    groupLabel: 'ANALYSIS',
    description:
      'Measure whether verified corrections generalize across unseen cases and rule variations.',
    plannedPhase: 'F7',
    icon: 'git-compare-arrows',
    keywords: ['generalization', 'holdout', 'unseen', 'regression', 'cross-policy'],
  },
  {
    id: 'fairness-auditor',
    label: 'Fairness Auditor',
    path: '/fairness',
    group: NavigationGroupId.ANALYSIS,
    groupLabel: 'ANALYSIS',
    description:
      'Evaluate consistency across protected and counterfactual attribute perturbations under formal rules.',
    plannedPhase: 'F8',
    icon: 'scale',
    keywords: ['bias', 'parity', 'counterfactual', 'consistency', 'protected attributes'],
  },
  {
    id: 'experiment-registry',
    label: 'Experiment Registry',
    path: '/experiments',
    group: NavigationGroupId.SYSTEM,
    groupLabel: 'SYSTEM',
    description:
      'Track experiment configurations, provenance states, solver logs, and reproducible artifacts.',
    plannedPhase: 'F9',
    icon: 'database',
    keywords: ['runs', 'history', 'logs', 'reproducibility', 'export', 'artifacts'],
  },
  {
    id: 'system-settings',
    label: 'System Settings',
    path: '/settings',
    group: NavigationGroupId.SYSTEM,
    groupLabel: 'SYSTEM',
    description:
      'Configure frontend interface preferences, accessibility options, and future backend endpoint URL.',
    plannedPhase: 'F0 Foundation',
    icon: 'settings',
    keywords: ['preferences', 'api url', 'accessibility', 'motion', 'sidebar', 'config'],
  },
];

export const NAVIGATION_GROUPS: readonly NavigationGroup[] = [
  {
    id: NavigationGroupId.OVERVIEW,
    label: 'OVERVIEW',
    items: NAVIGATION_ITEMS.filter((item) => item.group === NavigationGroupId.OVERVIEW),
  },
  {
    id: NavigationGroupId.DISCOVERY,
    label: 'DISCOVERY',
    items: NAVIGATION_ITEMS.filter((item) => item.group === NavigationGroupId.DISCOVERY),
  },
  {
    id: NavigationGroupId.ANALYSIS,
    label: 'ANALYSIS',
    items: NAVIGATION_ITEMS.filter((item) => item.group === NavigationGroupId.ANALYSIS),
  },
  {
    id: NavigationGroupId.SYSTEM,
    label: 'SYSTEM',
    items: NAVIGATION_ITEMS.filter((item) => item.group === NavigationGroupId.SYSTEM),
  },
];

export function findNavigationItemByPath(pathname: string): NavigationItem | undefined {
  const normalized = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return NAVIGATION_ITEMS.find((item) => item.path === normalized);
}

export function searchNavigationItems(query: string): readonly NavigationItem[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return NAVIGATION_ITEMS;
  }

  return NAVIGATION_ITEMS.filter((item) => {
    const haystack = [item.label, item.groupLabel, item.description, item.path, ...item.keywords]
      .join(' ')
      .toLowerCase();
    return haystack.includes(trimmed);
  });
}
