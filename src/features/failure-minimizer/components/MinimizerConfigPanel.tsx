import { AlertTriangle, Play } from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Select,
  StatusBadge,
} from '../../../components/ui';
import {
  FailurePredicateId,
  MinimizerDraftConfig,
  MinimizerStrategyId,
  WorkspaceMode,
} from '../../../types';
import {
  FAILURE_PREDICATE_CATALOG,
  MINIMIZER_STRATEGY_CATALOG,
  validateMinimizerDraftConfig,
} from '../../../utils';

export interface MinimizerConfigPanelProps {
  config: MinimizerDraftConfig;
  availableCaseIds: readonly string[];
  workspaceMode: WorkspaceMode;
  providerConnected?: boolean;
  submitting?: boolean;
  submitError?: string | null;
  onChange: (next: MinimizerDraftConfig) => void;
  onSubmit?: () => void;
}

export function MinimizerConfigPanel({
  config,
  availableCaseIds,
  workspaceMode,
  providerConnected = false,
  submitting = false,
  submitError = null,
  onChange,
  onSubmit,
}: MinimizerConfigPanelProps) {
  const validation = validateMinimizerDraftConfig(config);
  const canExecute =
    workspaceMode === WorkspaceMode.LIVE_BACKEND &&
    providerConnected &&
    validation.valid &&
    !submitting &&
    Boolean(onSubmit);

  const selectedPredicate = FAILURE_PREDICATE_CATALOG.find((p) => p.id === config.predicateId);
  const selectedStrategy = MINIMIZER_STRATEGY_CATALOG.find((s) => s.id === config.strategyId);

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
            Minimization Configuration
          </h2>
          <p className="text-xs text-[#94A3B8]">
            Define the failure-preserving predicate, reduction algorithm, and resource caps.
            Frontend preview validates parameters only and never simulates model or solver runs.
          </p>
        </div>
        <StatusBadge
          tone={validation.valid ? 'verified' : 'failure'}
          label={validation.valid ? 'Config valid' : `${validation.errors.length} error(s)`}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        <Select
          label="Source failing case"
          value={config.sourceCaseId}
          onChange={(e) => onChange({ ...config, sourceCaseId: e.target.value })}
          options={
            availableCaseIds.length > 0
              ? availableCaseIds.map((id) => ({ value: id, label: id }))
              : [{ value: '', label: 'No cases loaded' }]
          }
        />

        <Select
          label="Failure predicate"
          value={config.predicateId}
          onChange={(e) =>
            onChange({ ...config, predicateId: e.target.value as FailurePredicateId })
          }
          options={FAILURE_PREDICATE_CATALOG.map((p) => ({ value: p.id, label: p.label }))}
          helperText={selectedPredicate?.description}
        />

        <Select
          label="Reduction strategy"
          value={config.strategyId}
          onChange={(e) =>
            onChange({ ...config, strategyId: e.target.value as MinimizerStrategyId })
          }
          options={MINIMIZER_STRATEGY_CATALOG.map((s) => ({ value: s.id, label: s.label }))}
          helperText={selectedStrategy?.description}
        />

        <Input
          label="Max target model calls"
          type="number"
          min={1}
          max={500}
          value={String(config.maxTargetModelCalls)}
          onChange={(e) =>
            onChange({
              ...config,
              maxTargetModelCalls: Number.parseInt(e.target.value || '0', 10),
            })
          }
        />

        <Input
          label="Max solver calls"
          type="number"
          min={1}
          max={1000}
          value={String(config.maxSolverCalls)}
          onChange={(e) =>
            onChange({
              ...config,
              maxSolverCalls: Number.parseInt(e.target.value || '0', 10),
            })
          }
        />

        <Input
          label="Solver timeout (ms)"
          type="number"
          min={100}
          max={60000}
          value={String(config.solverTimeoutMs)}
          onChange={(e) =>
            onChange({
              ...config,
              solverTimeoutMs: Number.parseInt(e.target.value || '0', 10),
            })
          }
        />
      </div>

      <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
        <input
          type="checkbox"
          checked={config.preserveKnownConflicts}
          onChange={(e) => onChange({ ...config, preserveKnownConflicts: e.target.checked })}
          className="h-4 w-4 rounded border-[#252C38] bg-[#090B10] accent-[#8B5CF6]"
        />
        <span>Preserve conflicting multi-assertion sets during reduction</span>
      </label>

      {validation.errors.length > 0 && (
        <ul
          role="alert"
          className="space-y-1 rounded-[6px] border border-[#4E2328] bg-[#1E1214] px-3.5 py-2.5 text-xs text-[#FCA5A5]"
        >
          {validation.errors.map((err) => (
            <li key={err}>{err}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#252C38] pt-3">
        <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />
          <span>
            {canExecute
              ? 'Backend connected. Live minimization submission requires POST /minimizer/runs.'
              : 'Execution disabled: connect the Python delta-debugging & Z3 backend to run minimization.'}
          </span>
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={!canExecute}
          onClick={onSubmit}
          title={
            canExecute
              ? 'Submit minimization run'
              : 'Requires connected Python / FastAPI / Z3 backend and inference provider'
          }
          leadingIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {submitting ? 'Running Minimization…' : 'Run Minimization'}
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
