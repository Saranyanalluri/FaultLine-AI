import { FormEvent, useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Select,
  StatusBadge,
} from '../../../components/ui';
import type { ExecutionDefaultsConfig, ProviderId } from '../../../types';
import {
  DEFAULT_EXECUTION_DEFAULTS,
  loadExecutionDefaults,
  saveExecutionDefaults,
  validateExecutionDefaults,
} from '../../../utils';

export interface ExecutionDefaultsCardProps {
  onSaved?: (config: ExecutionDefaultsConfig) => void;
  onError?: (message: string) => void;
  refreshSignal?: number;
}

export function ExecutionDefaultsCard({
  onSaved,
  onError,
  refreshSignal = 0,
}: ExecutionDefaultsCardProps) {
  const [form, setForm] = useState<ExecutionDefaultsConfig>(() => loadExecutionDefaults());
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setForm(loadExecutionDefaults());
    setDirty(false);
  }, [refreshSignal]);

  const validation = validateExecutionDefaults(form);

  const updateField = <K extends keyof ExecutionDefaultsConfig>(
    key: K,
    value: ExecutionDefaultsConfig[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validation.valid) {
      onError?.(validation.errors[0] ?? 'Please fix invalid execution defaults.');
      return;
    }
    const result = saveExecutionDefaults(form);
    if (!result.ok) {
      onError?.(result.error ?? 'Unable to save execution defaults.');
      return;
    }
    setDirty(false);
    onSaved?.(form);
  };

  const handleReset = () => {
    setForm({ ...DEFAULT_EXECUTION_DEFAULTS });
    setDirty(true);
  };

  return (
    <Card>
      <form onSubmit={handleSubmit}>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle>Model Provider, Execution Defaults &amp; Resource Limits</CardTitle>
              <CardDescription>
                Draft defaults saved locally for future backend runs. No API keys, tokens, or
                credentials are collected or stored in browser storage.
              </CardDescription>
            </div>
            <StatusBadge tone="verified" label="No credentials stored" />
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Select
              label="Default provider adapter"
              value={form.defaultProviderId}
              onChange={(event) =>
                updateField('defaultProviderId', event.target.value as ProviderId)
              }
              helperText="Adapter label only; provider auth runs server-side."
              options={[
                { value: 'ollama', label: 'Ollama (local)' },
                { value: 'openai_compatible', label: 'OpenAI-compatible API' },
                { value: 'gemini_api', label: 'Gemini API (server-side)' },
                { value: 'custom_adapter', label: 'Custom adapter' },
              ]}
            />

            <Input
              label="Default model identifier"
              mono
              value={form.defaultModelId}
              onChange={(event) => updateField('defaultModelId', event.target.value)}
              placeholder="llama3.2:3b"
              helperText="Non-secret model tag passed to the future backend."
            />

            <Input
              label="Temperature (0–2)"
              type="number"
              step="0.1"
              min={0}
              max={2}
              mono
              value={String(form.defaultTemperature)}
              onChange={(event) =>
                updateField('defaultTemperature', Number(event.target.value))
              }
              helperText="0 recommended for deterministic evaluations."
            />

            <Input
              label="Max output tokens"
              type="number"
              step="1"
              min={16}
              max={16384}
              mono
              value={String(form.defaultMaxOutputTokens)}
              onChange={(event) =>
                updateField('defaultMaxOutputTokens', Number(event.target.value))
              }
              helperText="Integer between 16 and 16384."
            />

            <Input
              label="Request timeout (seconds)"
              type="number"
              step="1"
              min={5}
              max={600}
              mono
              value={String(form.defaultRequestTimeoutSeconds)}
              onChange={(event) =>
                updateField('defaultRequestTimeoutSeconds', Number(event.target.value))
              }
              helperText="Model call timeout limit (5–600 s)."
            />

            <Input
              label="Z3 solver timeout (ms)"
              type="number"
              step="100"
              min={100}
              max={60000}
              mono
              value={String(form.defaultSolverTimeoutMs)}
              onChange={(event) =>
                updateField('defaultSolverTimeoutMs', Number(event.target.value))
              }
              helperText="Per-case SMT verification cap (100–60000 ms)."
            />

            <Input
              label="Max retries"
              type="number"
              step="1"
              min={0}
              max={5}
              mono
              value={String(form.defaultMaxRetries)}
              onChange={(event) =>
                updateField('defaultMaxRetries', Number(event.target.value))
              }
              helperText="Automatic retry cap per failed call (0–5)."
            />

            <Input
              label="Max concurrency"
              type="number"
              step="1"
              min={1}
              max={16}
              mono
              value={String(form.defaultMaxConcurrency)}
              onChange={(event) =>
                updateField('defaultMaxConcurrency', Number(event.target.value))
              }
              helperText="Defaults to 1 for sequential local inference."
            />

            <Input
              label="Max target model calls"
              type="number"
              step="1"
              min={1}
              max={10000}
              mono
              value={String(form.defaultMaxTargetModelCalls)}
              onChange={(event) =>
                updateField('defaultMaxTargetModelCalls', Number(event.target.value))
              }
              helperText="Run-level call budget safeguard."
            />

            <Input
              label="Max generated cases"
              type="number"
              step="1"
              min={1}
              max={10000}
              mono
              value={String(form.defaultMaxGeneratedCases)}
              onChange={(event) =>
                updateField('defaultMaxGeneratedCases', Number(event.target.value))
              }
              helperText="Upper bound on generated test cases per run."
            />
          </div>

          {!validation.valid && (
            <div
              role="alert"
              className="rounded-[6px] border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]"
            >
              <p className="font-medium">Please resolve the following validation issues:</p>
              <ul className="mt-1 list-disc list-inside space-y-0.5">
                {validation.errors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-xs text-[#94A3B8] leading-relaxed">
            These settings do not execute any model calls or solver runs inside the browser. They
            are stored locally under{' '}
            <code className="font-mono text-[#CBD5E1]">faultline.executionDefaults.v1</code> for
            future backend integration.
          </p>
        </CardContent>

        <CardFooter>
          <span className="text-xs text-[#94A3B8]">
            {dirty ? 'Unsaved changes' : 'Synced with local browser storage'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleReset}
            >
              Reset defaults
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!validation.valid}
              leadingIcon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Save defaults
            </Button>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
}
