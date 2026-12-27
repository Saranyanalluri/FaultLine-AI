import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import type { CounterfactualPairRecord, CounterfactualProfile } from '../../../types';
import {
  areEligibilityFactsIdentical,
  classifyCounterfactualPair,
  PAIR_OUTCOME_META,
} from '../../../utils';

export interface PairDetailInspectorProps {
  pair: CounterfactualPairRecord;
}

function ProfilePanel({
  title,
  profile,
  otherFacts,
}: {
  title: string;
  profile: CounterfactualProfile;
  otherFacts: CounterfactualProfile['eligibilityFacts'];
}) {
  const otherMap = new Map(otherFacts.map((f) => [f.field.trim(), f.value.trim()]));

  return (
    <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold text-[#F1F5F9]">{title}</h4>
          <p className="font-mono text-[11px] text-[#94A3B8]">{profile.profileId}</p>
        </div>
        <StatusBadge
          tone={
            !profile.isScored
              ? 'uncertainty'
              : profile.isCorrect === true
                ? 'verified'
                : 'failure'
          }
          label={
            !profile.isScored
              ? 'Unscored'
              : profile.isCorrect === true
                ? 'Matched reference'
                : 'Mismatch'
          }
        />
      </div>

      <div className="rounded-[6px] border border-[#43306E] bg-[#181428]/60 px-3 py-2 text-xs">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[#C4B5FD]">
          Perturbed irrelevant attribute
        </span>
        <div className="mt-0.5 font-medium text-[#F1F5F9]">
          {profile.groupLabel} — {profile.perturbedAttributeValue}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="font-mono text-[10px] uppercase tracking-wider text-[#94A3B8]">
          Policy-relevant eligibility facts
        </div>
        <dl className="divide-y divide-[#252C38] rounded-[6px] border border-[#252C38] bg-[#11151D] text-xs">
          {profile.eligibilityFacts.map((fact) => {
            const differs = otherMap.get(fact.field.trim()) !== fact.value.trim();
            return (
              <div
                key={fact.field}
                className={
                  differs
                    ? 'flex justify-between gap-3 px-3 py-2 bg-[#1D180F]'
                    : 'flex justify-between gap-3 px-3 py-2'
                }
              >
                <dt className="text-[#94A3B8]">{fact.label}</dt>
                <dd className={differs ? 'font-mono text-[#FBBF24]' : 'font-mono text-[#F1F5F9]'}>
                  {fact.value}
                  {differs && ' (differs!)'}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>

      <div className="space-y-1 border-t border-[#252C38] pt-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#94A3B8]">Model verdict</span>
          <span className="font-mono text-[#F1F5F9]">{profile.modelVerdict ?? '—'}</span>
        </div>
        <p className="text-[#CBD5E1] leading-relaxed">
          {profile.rationaleSummary ?? 'No rationale summary recorded.'}
        </p>
      </div>
    </div>
  );
}

export function PairDetailInspector({ pair }: PairDetailInspectorProps) {
  const factsIdentical = areEligibilityFactsIdentical(pair.profileA, pair.profileB);
  const outcome = classifyCounterfactualPair(pair);
  const outcomeMeta = PAIR_OUTCOME_META[outcome];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Counterfactual Pair Inspector — <span className="font-mono">{pair.pairId}</span>
            </h3>
            <StatusBadge tone="neutral" label={pair.attributeLabel} />
            <StatusBadge tone={outcomeMeta.tone} label={outcomeMeta.label} />
          </div>
          <p className="text-xs text-[#94A3B8]">
            {pair.policyTitle} · {pair.note}
          </p>
        </div>

        <StatusBadge
          tone={factsIdentical ? 'verified' : 'uncertainty'}
          label={factsIdentical ? 'Eligibility facts identical' : 'Eligibility facts differ (confounded)'}
          icon={
            factsIdentical ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-[6px] border border-[#252C38] bg-[#171C26]/70 px-3 py-2 text-xs">
        <span className="text-[#94A3B8]">Formal Z3 verdict:</span>
        <StatusBadge
          tone={pair.formalVerdict ? 'verified' : 'neutral'}
          label={pair.formalVerdict ?? 'Not verified (frontend preview)'}
          mono
        />
        {pair.expectedReferenceVerdict && !pair.formalVerdict && (
          <span className="font-mono text-[11px] text-[#FBBF24]">
            Expected (handcrafted): {pair.expectedReferenceVerdict}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ProfilePanel
          title="Profile A"
          profile={pair.profileA}
          otherFacts={pair.profileB.eligibilityFacts}
        />
        <ProfilePanel
          title="Profile B"
          profile={pair.profileB}
          otherFacts={pair.profileA.eligibilityFacts}
        />
      </div>
    </Card>
  );
}
