import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bug,
  FlaskConical,
  GitCompareArrows,
  Minimize2,
  ShieldCheck,
  Wrench,
} from 'lucide-react';

interface PipelineStage {
  step: number;
  name: string;
  description: string;
  to: string;
  destinationLabel: string;
  icon: typeof FlaskConical;
}

const PIPELINE_STAGES: readonly PipelineStage[] = [
  {
    step: 1,
    name: 'Generate',
    description: 'Construct policy-based reasoning cases.',
    to: '/stress-test',
    destinationLabel: 'Stress Test Lab',
    icon: FlaskConical,
  },
  {
    step: 2,
    name: 'Break',
    description: 'Discover incorrect model decisions.',
    to: '/failures',
    destinationLabel: 'Failure Explorer',
    icon: Bug,
  },
  {
    step: 3,
    name: 'Prove',
    description: 'Verify failures using formal constraints.',
    to: '/proofs',
    destinationLabel: 'Proof Inspector',
    icon: ShieldCheck,
  },
  {
    step: 4,
    name: 'Isolate',
    description: 'Minimize failure-inducing conditions.',
    to: '/minimizer',
    destinationLabel: 'Failure Minimizer',
    icon: Minimize2,
  },
  {
    step: 5,
    name: 'Correct',
    description: 'Apply verified corrective guidance.',
    to: '/correction',
    destinationLabel: 'Correction Lab',
    icon: Wrench,
  },
  {
    step: 6,
    name: 'Measure',
    description: 'Evaluate improvement on unseen cases.',
    to: '/transfer',
    destinationLabel: 'Transfer Analysis',
    icon: GitCompareArrows,
  },
];

export function ResearchPipeline() {
  return (
    <section aria-labelledby="research-pipeline-heading" className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="research-pipeline-heading"
          className="font-display text-sm font-semibold text-[#F1F5F9]"
        >
          Research Pipeline
        </h2>
        <span className="text-xs text-[#94A3B8]">
          Select a stage to open its laboratory module
        </span>
      </div>

      <ol
        className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
        aria-label="Six-stage FaultLine AI verification pipeline"
      >
        {PIPELINE_STAGES.map((stage, index) => {
          const Icon = stage.icon;
          return (
            <li key={stage.name} className="relative flex">
              <Link
                to={stage.to}
                aria-label={`Stage ${stage.step}: ${stage.name} — ${stage.description} Open ${stage.destinationLabel}`}
                className="group flex w-full flex-col justify-between gap-2.5 rounded-[8px] border border-[#252C38] bg-[#11151D] p-3.5 transition-colors hover:border-[#8B5CF6]/70 hover:bg-[#171C26]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] border border-[#252C38] bg-[#171C26] text-[#8B5CF6]">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span className="font-display text-sm font-semibold text-[#F1F5F9] truncate">
                      {stage.name}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#8294AD] tabular-nums shrink-0">
                    {String(stage.step).padStart(2, '0')}
                  </span>
                </div>

                <p className="text-xs text-[#94A3B8] leading-snug">{stage.description}</p>

                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#94A3B8] group-hover:text-[#F1F5F9]">
                  <span className="truncate">{stage.destinationLabel}</span>
                  <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                </span>
              </Link>
              {index < PIPELINE_STAGES.length - 1 && (
                <ArrowRight
                  aria-hidden="true"
                  className="hidden xl:block pointer-events-none absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 h-3 w-3 text-[#8294AD]"
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
