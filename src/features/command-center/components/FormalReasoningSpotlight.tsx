import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Info, XCircle } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StatusBadge,
} from '../../../components/ui';
import { ReasoningSpotlightExample } from '../../../types';
import { FORMAL_VERDICT_META } from '../../../utils';

export interface FormalReasoningSpotlightProps {
  example: ReasoningSpotlightExample;
}

export function FormalReasoningSpotlight({ example }: FormalReasoningSpotlightProps) {
  const modelMeta = FORMAL_VERDICT_META[example.illustrativeModelAnswer];
  const expectedMeta = FORMAL_VERDICT_META[example.expectedFormalVerdict];

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Formal Reasoning Spotlight</CardTitle>
            <StatusBadge
              tone="info"
              label="Methodology example"
              icon={<Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            />
          </div>
          <CardDescription>{example.bannerLabel}</CardDescription>
        </div>

        <Link to="/proofs" className="shrink-0">
          <Button
            variant="secondary"
            size="sm"
            trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Proof Inspector
          </Button>
        </Link>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2">
            <h3 className="text-xs font-semibold text-[#CBD5E1]">Policy rules</h3>
            <ul className="space-y-1.5 text-xs text-[#F1F5F9] leading-relaxed" role="list">
              {example.policyRules.map((rule) => (
                <li key={rule} className="flex gap-2">
                  <span className="text-[#8294AD]" aria-hidden="true">
                    ·
                  </span>
                  <span>{rule}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2">
            <h3 className="text-xs font-semibold text-[#CBD5E1]">Application facts</h3>
            <dl className="space-y-1.5 text-xs">
              {example.applicationFacts.map((fact) => (
                <div key={fact.name} className="flex items-baseline justify-between gap-2">
                  <dt className="text-[#94A3B8]">{fact.name}</dt>
                  <dd className="font-mono font-medium text-[#F1F5F9]">{fact.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2.5">
            <h3 className="text-xs font-semibold text-[#CBD5E1]">Illustrative comparison</h3>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#94A3B8]">Illustrative model answer</span>
              <StatusBadge tone={modelMeta.tone} label={modelMeta.code} mono />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#94A3B8]">Expected formal verdict</span>
              <StatusBadge tone={expectedMeta.tone} label={expectedMeta.code} mono />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[example.witnessA, example.witnessB].map((witness) => (
            <div
              key={witness.label}
              className="rounded-[6px] border border-[#252C38] bg-[#171C26] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
                  {witness.label}
                </h3>
                <StatusBadge
                  tone={witness.satisfied ? 'verified' : 'failure'}
                  label={witness.outcome}
                  icon={
                    witness.satisfied ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )
                  }
                />
              </div>

              <dl className="grid grid-cols-2 gap-2 rounded-[4px] border border-[#252C38] bg-[#090B10] p-3 text-xs font-mono">
                {witness.facts.map((fact) => (
                  <div key={fact.name}>
                    <dt className="text-[11px] text-[#94A3B8]">{fact.name}</dt>
                    <dd className="mt-0.5 font-medium text-[#F1F5F9] tabular-nums">{fact.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>

        <p className="text-xs text-[#CBD5E1] leading-relaxed">{example.explanation}</p>
      </CardContent>
    </Card>
  );
}
