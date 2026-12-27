import { useState } from 'react';
import { Input, Select, StatusBadge } from '../../../components/ui';
import {
  DatasetConfig,
  DuplicateHandlingMode,
  EXPERIMENT_LIMITS,
  ExperimentStrategyId,
  FormalVerdict,
  StrategyConfig,
} from '../../../types';
import { STRATEGY_CATALOG } from '../../../utils';

export interface StrategyAndDatasetSectionProps {
  strategy: StrategyConfig;
  dataset: DatasetConfig;
  onChangeStrategy: (next: StrategyConfig) => void;
  onChangeDataset: (next: DatasetConfig) => void;
}

export function StrategyAndDatasetSection({
  strategy,
  dataset,
  onChangeStrategy,
  onChangeDataset,
}: StrategyAndDatasetSectionProps) {
  const [explicitSeedsText, setExplicitSeedsText] = useState(
    dataset.explicitSeeds.join(', '),
  );
  const activeStrategy = STRATEGY_CATALOG.find((item) => item.id === strategy.strategyId);

  const targetSum =
    dataset.verdictTargets[FormalVerdict.ELIGIBLE] +
    dataset.verdictTargets[FormalVerdict.NOT_ELIGIBLE] +
    dataset.verdictTargets[FormalVerdict.UNDETERMINABLE] +
    dataset.verdictTargets[FormalVerdict.CONTRADICTORY];

  const handleExplicitSeedsChange = (raw: string) => {
    setExplicitSeedsText(raw);
    if (!raw.trim()) {
      onChangeDataset({ ...dataset, explicitSeeds: [] });
      return;
    }
    const parsed = raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map((part) => Number(part));
    onChangeDataset({ ...dataset, explicitSeeds: parsed });
  };

  return (
    <div className="space-y-6">
      <fieldset className="space-y-3">
        <legend className="font-display text-sm font-semibold text-[#F1F5F9]">
          Experiment strategy
        </legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {STRATEGY_CATALOG.map((item) => {
            const selected = strategy.strategyId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  onChangeStrategy({
                    ...strategy,
                    strategyId: item.id as ExperimentStrategyId,
                  })
                }
                className={`text-left rounded-[6px] border p-3.5 transition-colors cursor-pointer space-y-2 ${
                  selected
                    ? 'border-[#8B5CF6] bg-[#181428]'
                    : 'border-[#252C38] bg-[#090B10] hover:border-[#343E4F]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-[#F1F5F9]">
                    {item.label}
                  </span>
                  {item.id === 'adaptive_testing' && (
                    <StatusBadge tone="uncertainty" label="Future" />
                  )}
                </div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">{item.purpose}</p>
              </button>
            );
          })}
        </div>

        {activeStrategy && (
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 text-xs space-y-2">
            <p className="text-[#CBD5E1] leading-relaxed">
              <strong className="text-[#F1F5F9]">Limitations:</strong> {activeStrategy.limitations}
            </p>
            <p className="text-[#94A3B8]">
              <strong className="text-[#CBD5E1]">Required backend capabilities:</strong>{' '}
              {activeStrategy.requiredBackendCapabilities.join(' · ')}
            </p>
          </div>
        )}

        <label className="flex items-start gap-2.5 rounded-[6px] border border-[#252C38] bg-[#11151D] p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={strategy.matchedBudgetComparison}
            onChange={(e) =>
              onChangeStrategy({
                ...strategy,
                matchedBudgetComparison: e.target.checked,
              })
            }
            className="mt-0.5 h-4 w-4 accent-[#8B5CF6]"
          />
          <span className="text-xs text-[#CBD5E1] leading-relaxed">
            <strong className="text-[#F1F5F9]">Matched-budget adaptive vs. random comparison</strong>
            <br />
            Configures two future backend arms using equivalent target-model-call budgets. Does not
            imply adaptive testing performs better.
          </span>
        </label>

        {strategy.strategyId === 'adaptive_testing' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5">
            <Input
              label="Exploration weight"
              type="number"
              step="0.05"
              min={0}
              max={1}
              mono
              value={String(strategy.adaptiveParams.explorationWeight)}
              onChange={(e) =>
                onChangeStrategy({
                  ...strategy,
                  adaptiveParams: {
                    ...strategy.adaptiveParams,
                    explorationWeight: Number(e.target.value),
                  },
                })
              }
              helperText="Future backend parameter"
            />
            <Input
              label="Min observations / category"
              type="number"
              min={1}
              mono
              value={String(strategy.adaptiveParams.minObservationsPerCategory)}
              onChange={(e) =>
                onChangeStrategy({
                  ...strategy,
                  adaptiveParams: {
                    ...strategy.adaptiveParams,
                    minObservationsPerCategory: Math.trunc(Number(e.target.value)),
                  },
                })
              }
            />
            <Input
              label="Reweight interval (cases)"
              type="number"
              min={1}
              mono
              value={String(strategy.adaptiveParams.reweightIntervalCases)}
              onChange={(e) =>
                onChangeStrategy({
                  ...strategy,
                  adaptiveParams: {
                    ...strategy.adaptiveParams,
                    reweightIntervalCases: Math.trunc(Number(e.target.value)),
                  },
                })
              }
            />
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-4 border-t border-[#252C38] pt-5">
        <legend className="font-display text-sm font-semibold text-[#F1F5F9]">
          Dataset & seed configuration
        </legend>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            label="Requested case count"
            type="number"
            min={1}
            max={EXPERIMENT_LIMITS.maxCaseCount}
            mono
            value={String(dataset.requestedCaseCount)}
            onChange={(e) =>
              onChangeDataset({
                ...dataset,
                requestedCaseCount: Math.trunc(Number(e.target.value)),
              })
            }
          />
          <Input
            label="Generation seed"
            type="number"
            min={0}
            mono
            value={String(dataset.generationSeed)}
            onChange={(e) =>
              onChangeDataset({
                ...dataset,
                generationSeed: Math.trunc(Number(e.target.value)),
              })
            }
          />
          <Input
            label="Independent seed count"
            type="number"
            min={1}
            max={EXPERIMENT_LIMITS.maxIndependentSeeds}
            mono
            value={String(dataset.independentSeedCount)}
            onChange={(e) =>
              onChangeDataset({
                ...dataset,
                independentSeedCount: Math.trunc(Number(e.target.value)),
              })
            }
            helperText="Overridden when explicit seeds are set"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            label="Explicit seed list (optional)"
            value={explicitSeedsText}
            mono
            onChange={(e) => handleExplicitSeedsChange(e.target.value)}
            placeholder="e.g., 101, 202, 303"
            helperText="Comma-separated unique integers"
          />
          <Input
            label="Max expression complexity"
            type="number"
            min={1}
            max={EXPERIMENT_LIMITS.maxExpressionComplexity}
            mono
            value={String(dataset.maxExpressionComplexity)}
            onChange={(e) =>
              onChangeDataset({
                ...dataset,
                maxExpressionComplexity: Math.trunc(Number(e.target.value)),
              })
            }
          />
          <Input
            label="Max facts per case"
            type="number"
            min={1}
            max={EXPERIMENT_LIMITS.maxFactsPerCase}
            mono
            value={String(dataset.maxFactsPerCase)}
            onChange={(e) =>
              onChangeDataset({
                ...dataset,
                maxFactsPerCase: Math.trunc(Number(e.target.value)),
              })
            }
          />
        </div>

        <Select
          label="Duplicate-case handling preference"
          value={dataset.duplicateHandling}
          options={[
            { value: 'skip_duplicates', label: 'Skip duplicate generated cases' },
            { value: 'allow_duplicates', label: 'Allow duplicate cases (repeat sampling)' },
            { value: 'record_only', label: 'Record duplicate flag without dropping' },
          ]}
          onChange={(e) =>
            onChangeDataset({
              ...dataset,
              duplicateHandling: e.target.value as DuplicateHandlingMode,
            })
          }
        />

        <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-[#CBD5E1]">
              Requested verdict target distribution (%)
            </h4>
            <StatusBadge
              tone={Math.abs(targetSum - 100) <= 0.01 ? 'verified' : 'failure'}
              label={`Total: ${Number.isFinite(targetSum) ? targetSum.toFixed(1) : 'invalid'}%`}
              mono
            />
          </div>
          <p className="text-xs text-[#94A3B8]">
            Generation targets only — actual verdict distributions are determined exclusively by
            future Z3 backend verification.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([
              FormalVerdict.ELIGIBLE,
              FormalVerdict.NOT_ELIGIBLE,
              FormalVerdict.UNDETERMINABLE,
              FormalVerdict.CONTRADICTORY,
            ] as const).map((verdict) => (
              <Input
                key={verdict}
                label={verdict}
                type="number"
                min={0}
                max={100}
                mono
                value={String(dataset.verdictTargets[verdict])}
                onChange={(e) =>
                  onChangeDataset({
                    ...dataset,
                    verdictTargets: {
                      ...dataset.verdictTargets,
                      [verdict]: Number(e.target.value),
                    },
                  })
                }
              />
            ))}
          </div>
        </div>

        <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 space-y-3">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={dataset.heldOutEnabled}
              onChange={(e) =>
                onChangeDataset({
                  ...dataset,
                  heldOutEnabled: e.target.checked,
                })
              }
              className="mt-0.5 h-4 w-4 accent-[#8B5CF6]"
            />
            <span className="text-xs text-[#CBD5E1] leading-relaxed">
              <strong className="text-[#F1F5F9]">Separate held-out transfer dataset</strong>
              <br />
              Maintains an isolated seed and population never reused by adaptive discovery.
            </span>
          </label>
          {dataset.heldOutEnabled && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
              <Input
                label="Held-out dataset label"
                value={dataset.heldOutDatasetLabel}
                onChange={(e) =>
                  onChangeDataset({ ...dataset, heldOutDatasetLabel: e.target.value })
                }
              />
              <Input
                label="Held-out case count"
                type="number"
                min={1}
                max={EXPERIMENT_LIMITS.maxCaseCount}
                mono
                value={String(dataset.heldOutCaseCount)}
                onChange={(e) =>
                  onChangeDataset({
                    ...dataset,
                    heldOutCaseCount: Math.trunc(Number(e.target.value)),
                  })
                }
              />
              <Input
                label="Held-out seed (distinct)"
                type="number"
                min={0}
                mono
                value={String(dataset.heldOutSeed)}
                onChange={(e) =>
                  onChangeDataset({
                    ...dataset,
                    heldOutSeed: Math.trunc(Number(e.target.value)),
                  })
                }
              />
            </div>
          )}
        </div>
      </fieldset>
    </div>
  );
}
