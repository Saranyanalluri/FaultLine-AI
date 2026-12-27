import {
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  Info,
  Scale,
  XCircle,
} from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import {
  DataProvenance,
  EvidenceEvaluationStatus,
  FormalVerdict,
  NonVerdictOutcome,
} from '../../../types';
import { EVALUATION_STATUS_LABELS, SemanticTone } from '../../../utils';

export interface VerdictComparisonCardProps {
  modelVerdict: FormalVerdict | NonVerdictOutcome | null;
  /** Actual solver-verified formal verdict; null when not executed or unresolved. */
  formalVerdict: FormalVerdict | null;
  /** Separately labelled expected/handcrafted verdict; never merged with formalVerdict. */
  expectedVerdict: FormalVerdict | null;
  evaluationStatus: EvidenceEvaluationStatus;
  explanation: string;
  provenance: DataProvenance;
}

function getVerdictTone(verdict: FormalVerdict | NonVerdictOutcome | null): SemanticTone {
  switch (verdict) {
    case FormalVerdict.ELIGIBLE:
      return 'verified';
    case FormalVerdict.NOT_ELIGIBLE:
      return 'failure';
    case FormalVerdict.UNDETERMINABLE:
      return 'uncertainty';
    case FormalVerdict.CONTRADICTORY:
      return 'accent';
    case null:
      return 'neutral';
    default:
      return 'info';
  }
}

function getEvaluationTone(status: EvidenceEvaluationStatus): SemanticTone {
  switch (status) {
    case 'correct_agreement':
      return 'verified';
    case 'incorrect_verdict':
    case 'contradiction_missed':
      return 'failure';
    case 'unjustified_certainty':
      return 'uncertainty';
    case 'unscored_outcome':
      return 'info';
    default:
      return 'neutral';
  }
}

function getProvenanceLabel(provenance: DataProvenance): string {
  switch (provenance) {
    case DataProvenance.BACKEND_VERIFIED:
      return 'Backend verified';
    case DataProvenance.DEMO_FIXTURE:
      return 'DEMO_FIXTURE';
    case DataProvenance.FAILED:
      return 'Failed';
    default:
      return 'Unavailable';
  }
}

function renderVerdictIcon(verdict: FormalVerdict | NonVerdictOutcome | null) {
  switch (verdict) {
    case FormalVerdict.ELIGIBLE:
      return <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case FormalVerdict.NOT_ELIGIBLE:
      return <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case FormalVerdict.UNDETERMINABLE:
      return <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case FormalVerdict.CONTRADICTORY:
      return <Scale className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case null:
      return <CircleSlash className="h-4 w-4 shrink-0" aria-hidden="true" />;
    default:
      return <Info className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

export function VerdictComparisonCard({
  modelVerdict,
  formalVerdict,
  expectedVerdict,
  evaluationStatus,
  explanation,
  provenance,
}: VerdictComparisonCardProps) {
  const isDemo = provenance === DataProvenance.DEMO_FIXTURE;

  return (
    <Card elevated padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusBadge
          tone={getEvaluationTone(evaluationStatus)}
          label={EVALUATION_STATUS_LABELS[evaluationStatus]}
        />
        <StatusBadge
          tone={isDemo ? 'uncertainty' : provenance === DataProvenance.BACKEND_VERIFIED ? 'verified' : 'neutral'}
          label={getProvenanceLabel(provenance)}
          mono={isDemo}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2">
          <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
            Model Decision
          </div>
          <StatusBadge
            tone={getVerdictTone(modelVerdict)}
            label={modelVerdict ?? 'Not recorded'}
            icon={renderVerdictIcon(modelVerdict)}
            mono
          />
          <p className="text-xs text-[#94A3B8]">
            {isDemo
              ? 'Illustrative model answer — no model executed.'
              : 'Recorded output from the target model evaluation.'}
          </p>
        </div>

        <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2">
          <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
            Formal Verdict
          </div>
          {formalVerdict !== null ? (
            <>
              <StatusBadge
                tone={getVerdictTone(formalVerdict)}
                label={formalVerdict}
                icon={renderVerdictIcon(formalVerdict)}
                mono
              />
              <p className="text-xs text-[#94A3B8]">
                Recorded from executed formal verification.
              </p>
            </>
          ) : (
            <>
              <StatusBadge
                tone="neutral"
                label="Not verified"
                icon={<CircleSlash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              />
              <p className="text-xs text-[#94A3B8]">
                Formal solver has not executed for this record.
              </p>
            </>
          )}
        </div>
      </div>

      {expectedVerdict !== null && formalVerdict === null && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#4D3B18] bg-[#1D180F] px-3.5 py-2.5 text-xs">
          <span className="text-[#FBBF24]">
            Expected verdict (handcrafted reference, not solver-verified):
          </span>
          <StatusBadge
            tone={getVerdictTone(expectedVerdict)}
            label={expectedVerdict}
            icon={renderVerdictIcon(expectedVerdict)}
            mono
          />
        </div>
      )}

      <p className="text-sm text-[#E2E8F0] leading-relaxed">{explanation}</p>
    </Card>
  );
}
