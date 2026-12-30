import { useEffect, useMemo, useRef, useState } from 'react';
import { createApiClient } from '../../../services';
import type { ApiRequestOptions, FaultLineApiClient } from '../../../services/apiClient';
import { WorkspaceMode, type ApiResult, type InferenceCapability, type InferenceOperation } from '../../../types';

const DIGEST = /^[0-9a-f]{64}$/;
type RunBudget = { maxTargetModelCalls: number; maxSolverCalls: number };

export function useInferenceSubmission(operation: InferenceOperation, mode: WorkspaceMode, baseUrl: string) {
  const client = useMemo(
    () => mode === WorkspaceMode.LIVE_BACKEND ? createApiClient(baseUrl) : null,
    [mode, baseUrl],
  );
  const [loaded, setLoaded] = useState<{ client: FaultLineApiClient; capability: InferenceCapability } | null>(null);
  const [manifest, setManifest] = useState<{ client: FaultLineApiClient | null; digest: string } | null>(null);
  const [error, setError] = useState<{ client: FaultLineApiClient; message: string } | null>(null);
  const [submitting, setSubmitting] = useState<FaultLineApiClient | null>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    void client.listProviders({ signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      const capability = result.ok
        ? result.data.find((provider) => provider.providerId === 'ollama')?.executionCapabilities?.[operation]
        : { mode: 'unavailable' as const, reason: result.error.message };
      setLoaded({
        client,
        capability: capability ?? {
          mode: 'unavailable',
          reason: 'The backend did not report an execution capability for this operation.',
        },
      });
    });
    return () => {
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [client, operation]);

  const capability = loaded?.client === client ? loaded.capability : null;
  const digest = manifest?.client === client ? manifest.digest : '';
  const normalizedDigest = digest.trim().toLowerCase();
  const needsManifest = capability?.mode === 'approved_manifest';
  const canSubmit = capability?.mode === 'mock' || (needsManifest && DIGEST.test(normalizedDigest));
  const reason = capability?.reason ?? (client
    ? 'Checking backend execution capability.'
    : mode === WorkspaceMode.DEMO_FIXTURES
      ? 'Demonstration Mode shows saved illustrative results.'
      : 'Activate Live Backend mode to check execution availability.');

  async function submit<T>(
    budget: RunBudget,
    send: (api: FaultLineApiClient, options: ApiRequestOptions) => Promise<ApiResult<T>>,
    onSuccess: (data: T) => void,
  ) {
    if (!client || !canSubmit || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSubmitting(client);
    setError(null);
    const timeoutMs = needsManifest && capability?.requestTimeoutMs && capability.solverTimeoutMs
      ? Math.min(2_147_483_647, 5000 + 2 * (
        budget.maxTargetModelCalls * capability.requestTimeoutMs + budget.maxSolverCalls * capability.solverTimeoutMs
      ))
      : undefined;
    try {
      const result = await send(client, {
        signal: controller.signal,
        manifestSha256: needsManifest ? normalizedDigest : undefined,
        timeoutMs,
      });
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setError({ client, message: result.error.message });
        return;
      }
      if (needsManifest) setManifest(null);
      onSuccess(result.data);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setSubmitting(null);
      }
    }
  }

  return {
    canSubmit,
    submitting: submitting === client && client !== null,
    submitError: error?.client === client ? error.message : null,
    reason,
    approval: needsManifest
      ? {
          digest,
          error: digest && !DIGEST.test(normalizedDigest) ? 'Enter a 64-character hexadecimal digest.' : undefined,
          setDigest: (value: string) => setManifest({ client, digest: value }),
        }
      : null,
    submit,
  };
}
