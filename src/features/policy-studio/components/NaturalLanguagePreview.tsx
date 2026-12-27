import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '../../../components/ui';
import { ApplicantCase, PolicyDocument } from '../../../types';
import {
  renderApplicantCaseNaturalLanguage,
  renderPolicyNaturalLanguage,
} from '../../../utils';

export interface NaturalLanguagePreviewProps {
  policy: PolicyDocument;
  applicantCase: ApplicantCase;
}

export function NaturalLanguagePreview({
  policy,
  applicantCase,
}: NaturalLanguagePreviewProps) {
  const [copiedTarget, setCopiedTarget] = useState<'policy' | 'case' | null>(null);
  const policyText = renderPolicyNaturalLanguage(policy);
  const caseText = renderApplicantCaseNaturalLanguage(policy, applicantCase);

  const handleCopy = async (target: 'policy' | 'case', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 1600);
    } catch {
      setCopiedTarget(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#F1F5F9]">
            Deterministic policy text
          </h3>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleCopy('policy', policyText)}
            leadingIcon={
              copiedTarget === 'policy' ? (
                <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
          >
            {copiedTarget === 'policy' ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#E2E8F0]">
          {policyText}
        </pre>
      </div>

      <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[#F1F5F9]">
            Deterministic applicant description
          </h3>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleCopy('case', caseText)}
            leadingIcon={
              copiedTarget === 'case' ? (
                <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
          >
            {copiedTarget === 'case' ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#CBD5E1]">
          {caseText}
        </pre>
      </div>

      <p className="text-[11px] text-[#94A3B8] leading-relaxed">
        Rendered deterministically in TypeScript directly from the canonical AST and assertions. No
        LLM is used to summarize or simplify these statements.
      </p>
    </div>
  );
}
