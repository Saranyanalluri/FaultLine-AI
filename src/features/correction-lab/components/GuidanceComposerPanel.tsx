import { AlertTriangle, CheckCircle2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Select,
  StatusBadge,
  Textarea,
} from '../../../components/ui';
import {
  FAILURE_CATEGORY_LABELS,
  WorkspaceMode,
  type CorrectionDraftConfig,
  type FailureCategoryId,
} from '../../../types';
import { DISCLOSURE_CLASS_META, validateCorrectionDraftConfig } from '../../../utils';

export interface GuidanceComposerPanelProps {
  config: CorrectionDraftConfig;
  availableCaseIds: readonly string[];
  workspaceMode: WorkspaceMode;
  executionReady?: boolean;
  submitting?: boolean;
  submitError?: string | null;
  onChange: (next: CorrectionDraftConfig) => void;
  onSubmit?: () => void;
}

const CATEGORY_OPTIONS = (Object.keys(FAILURE_CATEGORY_LABELS) as FailureCategoryId[]).map(
  (id) => ({ value: id, label: FAILURE_CATEGORY_LABELS[id] }),
);

export function GuidanceComposerPanel({
  config,
  availableCaseIds,
  workspaceMode,
  executionReady = false,
  submitting = false,
  submitError = null,
  onChange,
  onSubmit,
}: GuidanceComposerPanelProps) {
  const validation = validateCorrectionDraftConfig(config);
  const disclosureMeta = DISCLOSURE_CLASS_META[validation.detectedDisclosureClass];
  const canExecute =
    workspaceMode === WorkspaceMode.LIVE_BACKEND &&
    executionReady &&
    validation.valid &&
    !submitting &&
    Boolean(onSubmit);

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Corrective Guidance Composer &amp; Disclosure Check
            </h2>
            <StatusBadge
              tone={disclosureMeta.tone}
              label={`Screen: ${disclosureMeta.shortLabel}`}
              icon={
                validation.detectedDisclosureClass === 'direct_answer_leak' ? (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )
              }
            />
          </div>
          <p className="text-xs text-[#94A3B8]">
            Draft general logical guidance from verified evidence. Local screening flags explicit
            verdict prescriptions and case IDs to distinguish reasoning principles from direct
            answer disclosure.
          </p>
        </div>

        <StatusBadge
          tone={canExecute ? 'verified' : 'neutral'}
          label={
            canExecute
              ? 'Ready to submit'
              : 'Execution unavailable'
          }
          icon={
            canExecute ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {availableCaseIds.length > 0 ? (
          <Select
            label="Source failure case ID"
            value={config.sourceCaseId}
            onChange={(e) => onChange({ ...config, sourceCaseId: e.target.value })}
            options={[
              { value: '', label: 'Select source failure...' },
              ...availableCaseIds.map((id) => ({ value: id, label: id })),
            ]}
          />
        ) : (
          <Input
            label="Source failure case ID"
            mono
            placeholder="e.g., DEMO-A-014"
            value={config.sourceCaseId}
            onChange={(e) => onChange({ ...config, sourceCaseId: e.target.value })}
          />
        )}

        <Input
          label="Guidance rule title"
          placeholder="Concise general principle title"
          value={config.guidanceTitle}
          onChange={(e) => onChange({ ...config, guidanceTitle: e.target.value })}
        />

        <Select
          label="Target failure category"
          value={config.targetCategoryId}
          onChange={(e) =>
            onChange({ ...config, targetCategoryId: e.target.value as FailureCategoryId })
          }
          options={CATEGORY_OPTIONS}
        />
        <Input
          label="Target model ID (optional)"
          mono
          value={config.modelId ?? ''}
          onChange={(e) => onChange({ ...config, modelId: e.target.value || undefined })}
        />
        <label className="flex items-center gap-2 text-xs text-[#CBD5E1]">
          <input
            type="checkbox"
            checked={config.includeWitnessPrinciple}
            onChange={(e) => onChange({ ...config, includeWitnessPrinciple: e.target.checked })}
          />
          Include witness principle in request
        </label>
      </div>

      <Textarea
        label="Corrective guidance rule (general principle — do not leak verdicts or case facts)"
        value={config.ruleText}
        onChange={(e) => onChange({ ...config, ruleText: e.target.value })}
        placeholder="State the general constraint-checking step the model should follow..."
        helperText="Structural heuristic screen only — backend leakage audit is required before formal transfer claims."
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          label="Max retries"
          type="number"
          min={0}
          max={1}
          mono
          value={String(config.maxRetries)}
          onChange={(e) =>
            onChange({ ...config, maxRetries: Number.parseInt(e.target.value || '0', 10) })
          }
        />
        <Input
          label="Max target model calls"
          type="number"
          min={1}
          max={500}
          mono
          value={String(config.maxTargetModelCalls)}
          onChange={(e) =>
            onChange({
              ...config,
              maxTargetModelCalls: Number.parseInt(e.target.value || '0', 10),
            })
          }
        />
        <Input
          label="Max Z3 solver calls"
          type="number"
          min={1}
          max={1000}
          mono
          value={String(config.maxSolverCalls)}
          onChange={(e) =>
            onChange({ ...config, maxSolverCalls: Number.parseInt(e.target.value || '0', 10) })
          }
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 text-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-medium text-[#F1F5F9]">
            {validation.detectedDisclosureClass === 'direct_answer_leak' ? (
              <AlertTriangle className="h-4 w-4 text-[#F87171]" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
            )}
            <span>{disclosureMeta.label}</span>
          </div>
          <ul className="list-disc pl-5 text-[#94A3B8] space-y-0.5">
            {validation.disclosureFindings.map((finding) => (
              <li key={finding}>{finding}</li>
            ))}
            {validation.errors.map((err) => (
              <li key={err} className="text-[#F87171]">
                {err}
              </li>
            ))}
          </ul>
        </div>

        <Button
          variant="primary"
          size="sm"
          disabled={!canExecute}
          onClick={onSubmit}
          title={
            canExecute
              ? 'Execute paired original, retry, and evidence-guided evaluation against the connected backend.'
              : undefined
          }
          leadingIcon={
            canExecute ? (
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            )
          }
        >
          {submitting ? 'Running Correction…' : 'Run Correction Evaluation'}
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

      <p className="text-[11px] text-[#94A3B8]">
        {workspaceMode === WorkspaceMode.DEMO_FIXTURES
          ? 'Demonstration Mode is active for viewing illustrative traces only; drafting here does not execute any model or solver calls.'
          : 'Connect a FastAPI backend service in System Settings to execute paired original, retry, and evidence-guided evaluations.'}
      </p>
    </Card>
  );
}
