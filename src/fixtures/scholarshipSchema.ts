import { DataProvenance } from '../types';

/**
 * Isolated development fixtures metadata.
 *
 * Notice: Do NOT import these fixtures as live measurements or render them
 * as actual backend outputs. They exist solely to document the target
 * scholarship eligibility contract for future phases (F1+).
 */
export const FIXTURE_ORIGIN_NOTICE = {
  provenance: DataProvenance.DEMO_FIXTURE,
  source: 'src/fixtures/scholarshipSchema.ts',
  warning:
    'Illustrative schema specification only. Not evaluated by Z3 or any language model.',
} as const;

export const SCHOLARSHIP_PIPELINE_STAGES = [
  {
    order: '01',
    title: 'Policy Formalization',
    route: '/policies',
    summary: 'Translate natural-language scholarship rules into structured SMT constraints.',
  },
  {
    order: '02',
    title: 'Stress Case Generation',
    route: '/stress-test',
    summary: 'Construct boundary and adversarial applicant profiles for model evaluation.',
  },
  {
    order: '03',
    title: 'Formal Verification',
    route: '/proofs',
    summary: 'Compare model output against independent Z3 satisfiability and entailment checks.',
  },
  {
    order: '04',
    title: 'Failure Minimization',
    route: '/minimizer',
    summary: 'Isolate minimal attribute combinations responsible for reasoning disagreements.',
  },
  {
    order: '05',
    title: 'Verified Correction',
    route: '/correction',
    summary: 'Derive proof-grounded guidance and test generalization on unseen cases.',
  },
] as const;

export const PLANNED_API_ENDPOINTS = [
  { method: 'GET', path: '/health', purpose: 'Backend, Z3, and Ollama readiness probe' },
  { method: 'GET', path: '/policies', purpose: 'List formalized policy specifications' },
  { method: 'POST', path: '/verify', purpose: 'Verify a single case using Z3 SMT solver' },
  { method: 'POST', path: '/stress-tests', purpose: 'Execute batch LLM evaluation jobs' },
  { method: 'GET', path: '/experiments', purpose: 'Retrieve stored experiment records' },
] as const;
