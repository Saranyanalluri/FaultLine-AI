import { useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { CodeBlock, Select, StatusBadge } from '../../../components/ui';
import {
  BASIC_SCHOLARSHIP_REFERENCE_CASES,
  createEmptyCaseForPolicy,
  SCHOLARSHIP_BASIC_TEMPLATE,
} from '../../../fixtures';
import { PolicyDocument } from '../../../types';
import { buildDeterministicPromptPreview, PROMPT_PREVIEW_LABEL } from '../../../utils';

export interface PromptInspectorSectionProps {
  policy: PolicyDocument | null;
}

export function PromptInspectorSection({ policy }: PromptInspectorSectionProps) {
  const isBasicPolicy = policy?.policyId === SCHOLARSHIP_BASIC_TEMPLATE.policyId;
  const availableCases = useMemo(() => {
    if (!policy) return [];
    if (isBasicPolicy) {
      return BASIC_SCHOLARSHIP_REFERENCE_CASES;
    }
    return [createEmptyCaseForPolicy(policy)];
  }, [isBasicPolicy, policy]);

  const [selectedCaseId, setSelectedCaseId] = useState<string>(
    availableCases[0]?.caseId ?? '',
  );

  const activeCase =
    availableCases.find((item) => item.caseId === selectedCaseId) ?? availableCases[0] ?? null;

  const preview = useMemo(() => {
    if (!policy || !activeCase) return null;
    return buildDeterministicPromptPreview(policy, activeCase);
  }, [activeCase, policy]);

  if (!policy || !preview) {
    return (
      <p className="text-sm text-[#94A3B8]">
        Select a policy snapshot to inspect the deterministic prompt preview.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[6px] border border-[#1E3A5F] bg-[#101A27] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[#BFDBFE]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#60A5FA]" aria-hidden="true" />
          <span>{PROMPT_PREVIEW_LABEL}</span>
        </div>
        <StatusBadge tone="info" label="Ground truth excluded" />
      </div>

      <Select
        label="Reference applicant case for preview"
        value={activeCase?.caseId ?? ''}
        options={availableCases.map((item) => ({
          value: item.caseId,
          label: item.label,
        }))}
        onChange={(e) => setSelectedCaseId(e.target.value)}
        helperText="Preview does not represent the final backend-generated prompt. Expected formal verdicts and Z3 witnesses are intentionally stripped."
      />

      <div className="space-y-3">
        <CodeBlock
          title="System Instruction"
          language="text"
          code={preview.systemInstruction}
        />
        <CodeBlock
          title="Human-Readable Policy & Applicant Facts"
          language="text"
          code={`${preview.humanReadablePolicy}\n\n${preview.applicantFactsText}`}
        />
        <CodeBlock
          title="Required Verdict Options & Response Format"
          language="json"
          code={`// Verdict options: ${preview.verdictOptions.join(' | ')}\n${preview.responseFormatJson}`}
        />
        <CodeBlock
          title="Combined Prompt Preview (copyable)"
          language="text"
          code={preview.fullPromptText}
          showLineNumbers
        />
      </div>
    </div>
  );
}
