import { RotateCcw } from 'lucide-react';
import { Button, StatusBadge } from '../../../components/ui';
import { MutationCategoryConfig, PolicyDocument } from '../../../types';
import {
  checkMutationCategoryCompatibility,
  computeNormalizedMutationWeights,
  MUTATION_CATEGORY_CATALOG,
  resetEnabledWeightsToUniform,
} from '../../../utils';

export interface MutationCategoriesSectionProps {
  policy: PolicyDocument | null;
  categories: readonly MutationCategoryConfig[];
  onChange: (next: MutationCategoryConfig[]) => void;
}

export function MutationCategoriesSection({
  policy,
  categories,
  onChange,
}: MutationCategoriesSectionProps) {
  const weightResult = computeNormalizedMutationWeights(categories);
  const weightById = new Map(weightResult.items.map((item) => [item.categoryId, item]));
  const configById = new Map(categories.map((item) => [item.categoryId, item]));

  const handleToggle = (categoryId: MutationCategoryConfig['categoryId'], enabled: boolean) => {
    onChange(
      categories.map((item) =>
        item.categoryId === categoryId ? { ...item, enabled } : item,
      ),
    );
  };

  const handleWeightChange = (categoryId: MutationCategoryConfig['categoryId'], raw: string) => {
    const parsed = raw.trim() === '' ? 0 : Number(raw);
    onChange(
      categories.map((item) =>
        item.categoryId === categoryId ? { ...item, weight: parsed } : item,
      ),
    );
  };

  const handleSelectAll = () => {
    onChange(categories.map((item) => ({ ...item, enabled: true })));
  };

  const handleClearAll = () => {
    onChange(categories.map((item) => ({ ...item, enabled: false })));
  };

  const handleResetUniform = () => {
    onChange(resetEnabledWeightsToUniform(categories));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#94A3B8] max-w-2xl leading-relaxed">
          Proportions describe intended relative sampling weights, not guaranteed observed
          frequencies. Adaptive strategies may adjust sampling priorities in future backend runs.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleSelectAll}>
            Select all
          </Button>
          <Button variant="secondary" size="sm" onClick={handleClearAll}>
            Clear all
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleResetUniform}
            leadingIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Reset to uniform
          </Button>
        </div>
      </div>

      {weightResult.positiveCategoryCount === 0 && (
        <div className="rounded-[6px] border border-[#4E2328] bg-[#1E1214] px-3.5 py-2.5 text-xs text-[#FCA5A5]">
          At least one enabled category must carry a positive sampling weight.
        </div>
      )}

      <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
          <caption className="sr-only">
            Mutation categories, compatibility checks, sampling weights, and normalized proportions
          </caption>
          <thead className="bg-[#171C26] text-[#94A3B8]">
            <tr className="border-b border-[#252C38]">
              <th scope="col" className="px-3 py-2.5 font-medium">
                Enabled
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Category & applicability
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Compatibility
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium text-right">
                Weight
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium text-right">
                Normalized %
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
            {MUTATION_CATEGORY_CATALOG.map((meta) => {
              const cfg = configById.get(meta.id) ?? {
                categoryId: meta.id,
                enabled: false,
                weight: 0,
              };
              const norm = weightById.get(meta.id);
              const compat = checkMutationCategoryCompatibility(meta.id, policy);
              const invalidWeight = !Number.isFinite(cfg.weight) || cfg.weight < 0;

              return (
                <tr key={meta.id} className="hover:bg-[#11151D]">
                  <td className="px-3 py-3 align-top">
                    <input
                      type="checkbox"
                      checked={cfg.enabled}
                      aria-label={`Enable ${meta.label}`}
                      onChange={(e) => handleToggle(meta.id, e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#8B5CF6] cursor-pointer"
                    />
                  </td>
                  <td className="px-3 py-3 align-top space-y-1">
                    <div className="font-medium text-[#F1F5F9]">{meta.label}</div>
                    <p className="text-[#94A3B8] leading-relaxed">{meta.explanation}</p>
                    <p className="text-[11px] text-[#8294AD]">
                      Applies to: {meta.applicableCharacteristics}
                    </p>
                  </td>
                  <td className="px-3 py-3 align-top space-y-1">
                    <StatusBadge
                      tone={
                        compat.status === 'compatible'
                          ? 'verified'
                          : compat.status === 'incompatible'
                            ? 'failure'
                            : 'uncertainty'
                      }
                      label={
                        compat.status === 'compatible'
                          ? 'Compatible'
                          : compat.status === 'incompatible'
                            ? 'Incompatible'
                            : 'Unverified'
                      }
                    />
                    <p className="text-[11px] text-[#94A3B8] max-w-[180px] leading-snug">
                      {compat.reason}
                    </p>
                  </td>
                  <td className="px-3 py-3 align-top text-right">
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      disabled={!cfg.enabled}
                      aria-label={`Sampling weight for ${meta.label}`}
                      aria-invalid={invalidWeight}
                      value={Number.isFinite(cfg.weight) ? String(cfg.weight) : ''}
                      onChange={(e) => handleWeightChange(meta.id, e.target.value)}
                      className={`h-8 w-20 rounded-[4px] border bg-[#11151D] px-2 text-right font-mono text-xs text-[#F1F5F9] tabular-nums disabled:opacity-40 ${
                        invalidWeight ? 'border-[#F87171]' : 'border-[#252C38] focus:border-[#8B5CF6]'
                      }`}
                    />
                    {cfg.enabled && cfg.weight === 0 && (
                      <div className="mt-1 text-[10px] text-[#FBBF24]">Zero weight</div>
                    )}
                  </td>
                  <td className="px-3 py-3 align-top text-right font-mono tabular-nums text-[#CBD5E1]">
                    {cfg.enabled ? `${(norm?.proportionPercent ?? 0).toFixed(1)}%` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
