import { ShieldAlert } from 'lucide-react';
import { Button, Input, Select, StatusBadge } from '../../../components/ui';
import {
  EXPERIMENT_LIMITS,
  ProviderId,
  ProviderModelConfig,
} from '../../../types';
import { PROVIDER_CATALOG } from '../../../utils';

export interface ModelConfigSectionProps {
  modelConfig: ProviderModelConfig;
  onChange: (patch: Partial<ProviderModelConfig>) => void;
}

export function ModelConfigSection({ modelConfig, onChange }: ModelConfigSectionProps) {
  const activeProvider = PROVIDER_CATALOG.find((item) => item.id === modelConfig.providerId);

  return (
    <div className="space-y-4">
      <div className="rounded-[6px] border border-[#4D3B18] bg-[#1D180F] px-3.5 py-2.5 flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 text-xs text-[#FDE68A] leading-relaxed min-w-0">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-[#FBBF24]" aria-hidden="true" />
          <span>
            No model providers are called directly from the browser. API keys are never stored in
            browser-local storage or exported configurations.
          </span>
        </div>
        <StatusBadge tone="uncertainty" label="Provider unverified" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          label="Provider identifier"
          value={modelConfig.providerId}
          options={PROVIDER_CATALOG.map((provider) => ({
            value: provider.id,
            label: provider.label,
          }))}
          onChange={(e) => onChange({ providerId: e.target.value as ProviderId })}
          helperText={activeProvider?.description}
        />

        <div className="space-y-2">
          <Input
            label="Target model identifier"
            value={modelConfig.modelId}
            mono
            onChange={(e) => onChange({ modelId: e.target.value })}
            placeholder="e.g., llama3.2:3b"
            error={!modelConfig.modelId.trim() ? 'Model identifier is required.' : undefined}
            helperText="Suggested examples only — not confirmed installed or loaded."
          />
          {activeProvider && activeProvider.exampleModelIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#94A3B8]">Examples:</span>
              {activeProvider.exampleModelIds.map((exampleId) => (
                <Button
                  key={exampleId}
                  variant="ghost"
                  size="sm"
                  onClick={() => onChange({ modelId: exampleId })}
                  className="h-6 px-2 font-mono text-[11px] border border-[#252C38]"
                >
                  {exampleId}
                </Button>
              ))}
            </div>
          )}
        </div>
      </div>

      {activeProvider && (
        <p className="text-xs text-[#94A3B8]">
          Required adapter: <span className="font-mono text-[#CBD5E1]">{activeProvider.requiresBackendAdapter}</span>. {activeProvider.notes}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Input
          label="Temperature"
          type="number"
          step="0.1"
          min={0}
          max={2}
          mono
          value={String(modelConfig.temperature)}
          onChange={(e) => onChange({ temperature: Number(e.target.value) })}
          helperText="0.0 to 2.0"
        />
        <Input
          label="Max output tokens"
          type="number"
          min={16}
          max={EXPERIMENT_LIMITS.maxTokensLimit}
          mono
          value={String(modelConfig.maxOutputTokens)}
          onChange={(e) => onChange({ maxOutputTokens: Math.trunc(Number(e.target.value)) })}
          helperText={`16–${EXPERIMENT_LIMITS.maxTokensLimit}`}
        />
        <Input
          label="Request timeout (sec)"
          type="number"
          min={1}
          max={EXPERIMENT_LIMITS.maxTimeoutSeconds}
          mono
          value={String(modelConfig.requestTimeoutSeconds)}
          onChange={(e) => onChange({ requestTimeoutSeconds: Math.trunc(Number(e.target.value)) })}
          helperText={`1–${EXPERIMENT_LIMITS.maxTimeoutSeconds}s`}
        />
        <Input
          label="Model seed (optional)"
          type="number"
          min={0}
          mono
          value={modelConfig.seed === null ? '' : String(modelConfig.seed)}
          placeholder="Unset"
          onChange={(e) => {
            const raw = e.target.value.trim();
            onChange({ seed: raw === '' ? null : Math.trunc(Number(raw)) });
          }}
          helperText="Provider-dependent"
        />
      </div>

      <p className="text-xs text-[#94A3B8] leading-relaxed">
        Model seed support varies by provider and runtime backend. Setting a seed does not guarantee
        bitwise-identical or completely deterministic outputs across runs.
      </p>
    </div>
  );
}
