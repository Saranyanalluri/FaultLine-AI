import { Link } from 'react-router-dom';
import { ExternalLink, Lock } from 'lucide-react';
import { Select, StatusBadge } from '../../../components/ui';
import { PolicyDocument, PolicySnapshot } from '../../../types';
import {
  countLeafConditions,
  createPolicySnapshot,
  validatePolicyStructure,
} from '../../../utils';

export interface PolicySelectionSectionProps {
  templates: readonly PolicyDocument[];
  localDrafts: readonly PolicyDocument[];
  snapshot: PolicySnapshot | null;
  onSelectSnapshot: (snapshot: PolicySnapshot) => void;
}

export function PolicySelectionSection({
  templates,
  localDrafts,
  snapshot,
  onSelectSnapshot,
}: PolicySelectionSectionProps) {
  const allCandidates = [...templates, ...localDrafts];
  const candidateMap = new Map<string, PolicyDocument>();
  for (const policy of allCandidates) {
    candidateMap.set(policy.policyId, policy);
  }

  const options = [
    ...templates.map((policy) => ({
      value: policy.policyId,
      label: `[Template] ${policy.title} (v${policy.policyVersion})`,
    })),
    ...localDrafts.map((policy) => {
      const report = validatePolicyStructure(policy);
      return {
        value: policy.policyId,
        label: `[Local Draft] ${policy.title} (v${policy.policyVersion})${report.valid ? '' : ' — INVALID'}`,
        disabled: !report.valid,
      };
    }),
  ];

  const activePolicy = snapshot?.policy ?? null;
  const activeValidation = activePolicy ? validatePolicyStructure(activePolicy) : null;
  const leafCount = activePolicy ? countLeafConditions(activePolicy.expression) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Select
            label="Policy selection (immutable snapshot)"
            value={activePolicy?.policyId ?? ''}
            options={options}
            onChange={(e) => {
              const chosen = candidateMap.get(e.target.value);
              if (!chosen) return;
              const check = validatePolicyStructure(chosen);
              if (!check.valid) return;
              onSelectSnapshot(createPolicySnapshot(chosen));
            }}
            helperText="Invalid local policy drafts are disabled and cannot be selected for experiment configurations."
          />
        </div>
        <Link
          to="/policies"
          className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#171C26] px-3 text-xs font-medium text-[#CBD5E1] hover:border-[#343E4F] hover:text-[#F1F5F9] whitespace-nowrap shrink-0"
        >
          <span>Open Policy Studio</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {activePolicy && activeValidation && (
        <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <h4 className="font-display text-sm font-semibold text-[#F1F5F9] truncate">
                {activePolicy.title}
              </h4>
              <p className="font-mono text-xs text-[#94A3B8]">
                {activePolicy.policyId} · v{activePolicy.policyVersion} · {activePolicy.domain}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                tone={activeValidation.valid ? 'verified' : 'failure'}
                label={
                  activeValidation.valid
                    ? 'Structure valid (not Z3-verified)'
                    : `${activeValidation.errorCount} structural error(s)`
                }
              />
              <StatusBadge
                tone={
                  activePolicy.provenance === 'synthetic_template'
                    ? 'info'
                    : activePolicy.provenance === 'imported_unverified'
                      ? 'uncertainty'
                      : 'neutral'
                }
                label={
                  activePolicy.provenance === 'synthetic_template'
                    ? 'Synthetic template'
                    : activePolicy.provenance === 'imported_unverified'
                      ? 'Imported (unverified)'
                      : 'Browser-local draft'
                }
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-[4px] border border-[#252C38] bg-[#11151D] p-2.5">
              <dt className="text-[#94A3B8]">Fields</dt>
              <dd className="mt-0.5 font-mono text-sm text-[#F1F5F9] tabular-nums">
                {activePolicy.fields.length}
              </dd>
            </div>
            <div className="rounded-[4px] border border-[#252C38] bg-[#11151D] p-2.5">
              <dt className="text-[#94A3B8]">Logical conditions</dt>
              <dd className="mt-0.5 font-mono text-sm text-[#F1F5F9] tabular-nums">
                {leafCount ?? '—'}
              </dd>
            </div>
            <div className="col-span-2 rounded-[4px] border border-[#252C38] bg-[#11151D] p-2.5">
              <dt className="flex items-center gap-1.5 text-[#94A3B8]">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Snapshot captured
              </dt>
              <dd className="mt-0.5 font-mono text-xs text-[#CBD5E1] break-all">
                {snapshot?.snapshotAtIso}
              </dd>
            </div>
          </dl>

          <p className="text-xs text-[#94A3B8] leading-relaxed">
            A deep copy of this policy is stored inside the experiment configuration so subsequent
            edits in Policy Studio never silently alter saved experiments.
          </p>
        </div>
      )}
    </div>
  );
}
