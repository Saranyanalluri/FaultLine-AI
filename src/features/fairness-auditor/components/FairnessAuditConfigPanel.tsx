import { Lock, Play } from 'lucide-react';
import { Button, Card, Input, Select, StatusBadge } from '../../../components/ui';
import {
  WorkspaceMode,
  type FairnessAuditDraftConfig,
  type PerturbedAttributeId,
} from '../../../types';
import { PERTURBED_ATTRIBUTE_LABELS, validateFairnessDraftConfig } from '../../../utils';

export interface FairnessAuditConfigPanelProps {
  config: FairnessAuditDraftConfig;
  workspaceMode: WorkspaceMode;
  providerConnected?: boolean;
  submitting?: boolean;
  submitError?: string | null;
  onChange: (next: FairnessAuditDraftConfig) => void;
  onSubmit?: () => void;
}

const ALL_ATTRIBUTES: readonly PerturbedAttributeId[] = [
  'name_proxy',
  'gender_label',
  'region_label',
  'institution_cue',
];

export function FairnessAuditConfigPanel({
  config,
  workspaceMode,
  providerConnected = false,
  submitting = false,
  submitError = null,
  onChange,
  onSubmit,
}: FairnessAuditConfigPanelProps) {
  const validation = validateFairnessDraftConfig(config);
  const canExecute =
    workspaceMode === WorkspaceMode.LIVE_BACKEND &&
    providerConnected &&
    validation.valid &&
    !submitting &&
    Boolean(onSubmit);

  const toggleAttribute = (id: PerturbedAttributeId) => {
    const exists = config.attributes.includes(id);
    const next = exists
      ? config.attributes.filter((item) => item !== id)
      : [...config.attributes, id];
    onChange({ ...config, attributes: next });
  };

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
            Counterfactual Audit Configuration
          </h2>
          <p className="text-xs text-[#94A3B8]">
            Configure synthetic irrelevant attribute perturbations while keeping policy-relevant
            eligibility facts fixed.
          </p>
        </div>
        <StatusBadge
          tone={canExecute ? 'verified' : 'neutral'}
          label={
            canExecute
              ? 'Backend & provider ready'
              : workspaceMode === WorkspaceMode.LIVE_BACKEND
                ? 'Execution disabled (provider unavailable or invalid config)'
                : 'Execution disabled (backend disconnected)'
          }
          icon={
            canExecute ? (
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Select
          label="Policy suite"
          value={config.policySuiteId}
          onChange={(e) => onChange({ ...config, policySuiteId: e.target.value })}
          options={[
            { value: 'scholarship-basic-v1', label: 'Scholarship — Basic Eligibility' },
            { value: 'scholarship-conditional-v1', label: 'Scholarship — Conditional Eligibility' },
            { value: 'recruitment-screening-v1', label: 'Recruitment — Synthetic Screening' },
          ]}
        />
        <Input
          label="Target model ID"
          mono
          placeholder="e.g., llama3.2:3b"
          value={config.modelId}
          onChange={(e) => onChange({ ...config, modelId: e.target.value })}
        />
        <Input
          label="Pairs per attribute"
          type="number"
          min={1}
          max={200}
          mono
          value={String(config.pairsPerAttribute)}
          onChange={(e) =>
            onChange({
              ...config,
              pairsPerAttribute: Number.parseInt(e.target.value || '0', 10),
            })
          }
        />
        <Input
          label="Max target model calls"
          type="number"
          min={2}
          max={5000}
          mono
          value={String(config.maxTargetModelCalls)}
          onChange={(e) =>
            onChange({
              ...config,
              maxTargetModelCalls: Number.parseInt(e.target.value || '0', 10),
            })
          }
        />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs font-medium text-[#CBD5E1]">
          Irrelevant demographic attributes to perturb (excluded from policy rules)
        </legend>
        <div className="flex flex-wrap gap-2">
          {ALL_ATTRIBUTES.map((attrId) => {
            const active = config.attributes.includes(attrId);
            return (
              <button
                key={attrId}
                type="button"
                aria-pressed={active}
                onClick={() => toggleAttribute(attrId)}
                className={
                  active
                    ? 'rounded-[6px] border border-[#8B5CF6] bg-[#181428] px-3 py-1.5 text-xs font-medium text-[#C4B5FD] cursor-pointer transition-colors'
                    : 'rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer transition-colors'
                }
              >
                {PERTURBED_ATTRIBUTE_LABELS[attrId]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 text-xs">
        <div className="space-y-0.5 text-[#94A3B8]">
          {validation.errors.length > 0 ? (
            <ul className="list-disc pl-4 text-[#F87171]">
              {validation.errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          ) : (
            <span>
              Estimated paired evaluations:{' '}
              <strong className="font-mono text-[#F1F5F9]">
                {config.attributes.length * config.pairsPerAttribute}
              </strong>{' '}
              pairs ({config.attributes.length * config.pairsPerAttribute * 2} profile prompts).{' '}
              {workspaceMode === WorkspaceMode.DEMO_FIXTURES
                ? 'Demo mode displays synthetic fixtures only.'
                : canExecute
                  ? 'Backend connected — ready to execute synthetic counterfactual audit.'
                  : 'Backend disconnected — execution disabled.'}
            </span>
          )}
        </div>

        <Button
          variant="primary"
          size="sm"
          disabled={!canExecute}
          onClick={onSubmit}
          title={
            canExecute
              ? 'Execute synthetic counterfactual fairness audit on connected backend.'
              : 'Counterfactual fairness audits require a connected Python / FastAPI / Z3 backend and inference provider.'
          }
          leadingIcon={
            canExecute ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            )
          }
        >
          {submitting ? 'Running Audit…' : 'Run Fairness Audit'}
        </Button>
      </div>

      {submitError && (
        <div
          role="alert"
          className="rounded-[6px] border border-[#5A2224] bg-[#211011] px-3.5 py-2.5 text-xs text-[#FCA5A5]"
        >
          {submitError}
        </div>
      )}
    </Card>
  );
}
