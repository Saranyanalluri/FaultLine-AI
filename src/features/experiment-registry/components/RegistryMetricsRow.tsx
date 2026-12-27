import { MetricCard } from '../../../components/ui';
import { DataProvenance, type RegistryExperimentRecord } from '../../../types';

export interface RegistryMetricsRowProps {
  records: readonly RegistryExperimentRecord[];
  overallProvenance: DataProvenance;
}

export function RegistryMetricsRow({ records, overallProvenance }: RegistryMetricsRowProps) {
  const localDraftCount = records.filter((r) => r.source === 'local_draft').length;
  const demoFixtureCount = records.filter((r) => r.source === 'demo_fixture').length;
  const backendCount = records.filter((r) => r.source === 'backend').length;
  const completedCount = records.filter((r) => r.status === 'completed').length;
  const failedCount = records.filter((r) => r.status === 'failed').length;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <MetricCard
        label="Experiments in view"
        value={String(records.length)}
        provenance={overallProvenance}
        note={
          records.length === 0
            ? 'No remote runs or local drafts loaded.'
            : `${localDraftCount} local draft${localDraftCount === 1 ? '' : 's'} · ${demoFixtureCount} demo · ${backendCount} backend`
        }
      />
      <MetricCard
        label="Local drafts"
        value={String(localDraftCount)}
        provenance={localDraftCount > 0 ? DataProvenance.UNAVAILABLE : overallProvenance}
        note="Browser-local configurations only. Not executed on any backend."
      />
      <MetricCard
        label="Completed runs"
        value={backendCount > 0 || demoFixtureCount > 0 ? String(completedCount) : null}
        provenance={backendCount > 0 ? DataProvenance.BACKEND_VERIFIED : overallProvenance}
        note={
          demoFixtureCount > 0 && backendCount === 0
            ? 'Count reflects synthetic demonstration fixtures only.'
            : backendCount > 0
              ? 'Reported by connected FastAPI backend.'
              : 'Requires a connected backend or loaded demo fixtures.'
        }
      />
      <MetricCard
        label="Failed runs"
        value={backendCount > 0 || demoFixtureCount > 0 ? String(failedCount) : null}
        provenance={backendCount > 0 ? DataProvenance.BACKEND_VERIFIED : overallProvenance}
        note="Failed or interrupted records remain visible for audit integrity."
      />
    </div>
  );
}
