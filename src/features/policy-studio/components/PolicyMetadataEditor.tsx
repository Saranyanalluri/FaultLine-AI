import { Input, Textarea } from '../../../components/ui';
import { PolicyDocument } from '../../../types';

export interface PolicyMetadataEditorProps {
  policy: PolicyDocument;
  readOnly: boolean;
  onChange: (patch: Partial<PolicyDocument>) => void;
}

export function PolicyMetadataEditor({
  policy,
  readOnly,
  onChange,
}: PolicyMetadataEditorProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Policy title"
          value={policy.title}
          disabled={readOnly}
          onChange={(event) => onChange({ title: event.target.value })}
        />
        <Input
          label="Policy identifier"
          mono
          value={policy.policyId}
          disabled={readOnly}
          helperText="Lowercase letters, digits, hyphens, or underscores."
          onChange={(event) => onChange({ policyId: event.target.value })}
        />
        <Input
          label="Policy version"
          mono
          value={policy.policyVersion}
          disabled={readOnly}
          onChange={(event) => onChange({ policyVersion: event.target.value })}
        />
        <Input
          label="Domain"
          mono
          value={policy.domain}
          disabled={readOnly}
          onChange={(event) => onChange({ domain: event.target.value })}
        />
      </div>

      <Textarea
        label="Description"
        value={policy.description}
        disabled={readOnly}
        onChange={(event) => onChange({ description: event.target.value })}
        className="min-h-[72px]"
      />

      <Textarea
        label="Research notes (optional)"
        value={policy.researchNotes ?? ''}
        disabled={readOnly}
        onChange={(event) => onChange({ researchNotes: event.target.value })}
        className="min-h-[64px]"
        placeholder="Document assumptions, provenance, or evaluation scope..."
      />

      <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2 text-xs text-[#94A3B8] flex flex-wrap items-center justify-between gap-2">
        <span>{policy.sourceLabel}</span>
        <span className="font-mono text-[11px] text-[#CBD5E1]">
          schema {policy.schemaVersion}
        </span>
      </div>
    </div>
  );
}
