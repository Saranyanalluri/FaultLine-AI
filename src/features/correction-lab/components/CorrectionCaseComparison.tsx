import { Link } from 'react-router-dom';
import { Minimize2, ShieldCheck } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import {
  FAILURE_CATEGORY_LABELS,
  type CorrectionArmAttempt,
  type CorrectionCaseRecord,
} from '../../../types';
import { DISCLOSURE_CLASS_META } from '../../../utils';

export interface CorrectionCaseComparisonProps {
  record: CorrectionCaseRecord;
}

function AttemptColumn({ attempt }: { attempt: CorrectionArmAttempt }) {
  const outcomeTone =
    attempt.isCorrect === true
      ? 'verified'
      : attempt.isCorrect === false
        ? 'failure'
        : 'neutral';

  const outcomeLabel =
    attempt.isCorrect === true
      ? 'Matched reference'
      : attempt.isCorrect === false
        ? 'Mismatch'
        : attempt.isScored
          ? 'Unclassified'
          : 'Unscored / excluded';

  return (
    <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#F1F5F9]">{attempt.label}</span>
        <StatusBadge tone={outcomeTone} label={outcomeLabel} />
      </div>

      <div className="space-y-1">
        <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
          Recorded model verdict
        </div>
        <div className="font-mono text-xs text-[#F1F5F9]">
          {attempt.responseVerdict ?? '—'}
        </div>
      </div>

      <p className="text-xs text-[#CBD5E1] leading-relaxed">
        {attempt.responseSummary ?? 'No response summary recorded.'}
      </p>

      <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-[#252C38] pt-2 font-mono text-[11px] text-[#94A3B8] tabular-nums">
        <span>Calls: {attempt.targetModelCalls ?? '—'}</span>
        <span>Solver: {attempt.solverCalls ?? '—'}</span>
        <span>Tokens: {attempt.estimatedTokens ?? '—'}</span>
      </div>
    </div>
  );
}

export function CorrectionCaseComparison({ record }: CorrectionCaseComparisonProps) {
  const disclosureMeta = DISCLOSURE_CLASS_META[record.disclosureClass];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Case Comparison — <span className="font-mono">{record.caseId}</span>
            </h3>
            <StatusBadge tone="neutral" label={FAILURE_CATEGORY_LABELS[record.failureCategoryId]} />
            <StatusBadge tone={disclosureMeta.tone} label={disclosureMeta.shortLabel} />
          </div>
          <p className="text-xs text-[#94A3B8]">{record.policyTitle} · {record.evidenceSummary}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/proofs?case=${encodeURIComponent(record.caseId)}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#11151D] px-2.5 text-xs font-medium text-[#F1F5F9] hover:bg-[#171C26] transition-colors"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Proof Inspector
          </Link>
          {record.hasMinimizedCounterexample && (
            <Link
              to={`/minimizer?case=${encodeURIComponent(record.caseId)}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#11151D] px-2.5 text-xs font-medium text-[#F1F5F9] hover:bg-[#171C26] transition-colors"
            >
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              Minimizer
            </Link>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-[6px] border border-[#252C38] bg-[#171C26]/70 px-3 py-2 text-xs">
        <span className="text-[#94A3B8]">Formal Z3 verdict:</span>
        <StatusBadge
          tone={record.formalVerdict ? 'verified' : 'neutral'}
          label={record.formalVerdict ?? 'Not verified (frontend preview)'}
          mono
        />
        {record.expectedReferenceVerdict && !record.formalVerdict && (
          <span className="font-mono text-[11px] text-[#FBBF24]">
            Expected (handcrafted): {record.expectedReferenceVerdict}
          </span>
        )}
        <span className="text-[#94A3B8] ml-auto">{record.disclosureNote}</span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <AttemptColumn attempt={record.original} />
        <AttemptColumn attempt={record.simpleRetry} />
        <AttemptColumn attempt={record.evidenceGuided} />
      </div>
    </Card>
  );
}
