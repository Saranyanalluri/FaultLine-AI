import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import { ReproducibilityManifest } from '../../../types';
import { getReproducibilityCompleteness } from '../../../utils';

export interface ReproducibilityManifestPanelProps {
  manifest: ReproducibilityManifest;
}

export function ReproducibilityManifestPanel({
  manifest,
}: ReproducibilityManifestPanelProps) {
  const completeness = getReproducibilityCompleteness(manifest);

  const rows: { label: string; value: string | number | null }[] = [
    { label: 'Experiment ID', value: manifest.experimentId },
    { label: 'Case ID', value: manifest.caseId },
    { label: 'Policy schema version', value: manifest.policySchemaVersion },
    { label: 'Policy version', value: manifest.policyVersion },
    { label: 'Policy snapshot hash', value: manifest.policySnapshotHash },
    { label: 'Dataset hash', value: manifest.datasetHash },
    { label: 'Dataset seed', value: manifest.datasetSeed },
    { label: 'Mutation config summary', value: manifest.mutationConfigSummary },
    { label: 'Prompt template version', value: manifest.promptTemplateVersion },
    { label: 'Prompt hash', value: manifest.promptHash },
    { label: 'Model provider', value: manifest.modelProvider },
    { label: 'Model ID', value: manifest.modelId },
    { label: 'Model version / digest', value: manifest.modelVersionOrDigest },
    { label: 'Model parameters summary', value: manifest.modelParametersSummary },
    { label: 'Solver version', value: manifest.solverVersion },
    { label: 'Solver config summary', value: manifest.solverConfigSummary },
    { label: 'Execution started (ISO)', value: manifest.executionStartedAtIso },
    { label: 'Execution ended (ISO)', value: manifest.executionEndedAtIso },
    { label: 'App version / commit', value: manifest.applicationVersionOrCommit },
  ];

  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
            Reproducibility Manifest
          </h3>
          <p className="text-xs text-[#94A3B8]">
            Missing digests, commits, seeds, and timestamps are preserved honestly as —. A record
            is never marked fully reproducible when required metadata is absent.
          </p>
        </div>
        <StatusBadge
          tone={completeness.fullyReproducible ? 'verified' : 'uncertainty'}
          label={
            completeness.fullyReproducible
              ? `Complete (${completeness.presentCount}/${completeness.totalFields})`
              : `Incomplete (${completeness.presentCount}/${completeness.totalFields})`
          }
          icon={
            completeness.fullyReproducible ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )
          }
        />
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex flex-col gap-0.5 rounded-[4px] border border-[#252C38] bg-[#090B10] px-3 py-2"
          >
            <dt className="text-[11px] font-medium text-[#94A3B8]">{row.label}</dt>
            <dd className="font-mono text-xs text-[#F1F5F9] break-all">
              {row.value !== null && row.value !== undefined && row.value !== ''
                ? String(row.value)
                : '—'}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
