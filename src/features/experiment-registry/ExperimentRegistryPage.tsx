import { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, FlaskConical, RefreshCw } from 'lucide-react';
import {
  BackendConnectionIndicator,
  Button,
  Card,
  CardContent,
  DataStateNotice,
  EmptyState,
  PageHeader,
  StatusBadge,
  useToast,
} from '../../components/ui';
import { loadRegistryRecords } from '../../services';
import { useAppState } from '../../state';
import {
  DataProvenance,
  WorkspaceMode,
  type DataLoadState,
  type ExperimentConfig,
  type RegistryExperimentRecord,
  type RegistryFilterOptions,
} from '../../types';
import {
  deleteExperimentDraft,
  filterAndSortRegistryRecords,
  loadLocalExperimentDrafts,
  mapLocalDraftToRegistryRecord,
  renameExperimentDraft,
  saveLocalExperimentDrafts,
} from '../../utils';
import { RegistryDetailInspector } from './components/RegistryDetailInspector';
import { RegistryExportDialog } from './components/RegistryExportDialog';
import { RegistryMetricsRow } from './components/RegistryMetricsRow';
import { RegistryTable } from './components/RegistryTable';

const INITIAL_FILTERS: RegistryFilterOptions = {
  search: '',
  status: 'all',
  strategy: 'all',
  source: 'all',
  sortBy: 'updated_desc',
};

export function ExperimentRegistryPage() {
  const { workspaceMode, backendStatus, preferences, enterDemoMode, exitDemoMode } = useAppState();
  const { pushToast } = useToast();

  const [remoteRecords, setRemoteRecords] = useState<readonly RegistryExperimentRecord[]>([]);
  const [remoteProvenance, setRemoteProvenance] = useState<DataProvenance>(
    DataProvenance.UNAVAILABLE,
  );
  const [remoteLoadState, setRemoteLoadState] = useState<DataLoadState>('unavailable');
  const [remoteMessage, setRemoteMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [localDrafts, setLocalDrafts] = useState<ExperimentConfig[]>([]);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);

  const [filters, setFilters] = useState<RegistryFilterOptions>(INITIAL_FILTERS);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [exportRecord, setExportRecord] = useState<RegistryExperimentRecord | null>(null);

  const refreshLocalDrafts = useCallback(() => {
    const result = loadLocalExperimentDrafts();
    setLocalDrafts(result.drafts);
    setDraftWarning(result.warning ?? null);
  }, []);

  const refreshRemoteRecords = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setRemoteLoadState('loading');
      try {
        const result = await loadRegistryRecords({
          workspaceMode,
          apiBaseUrl: preferences.apiBaseUrlDraft,
          signal,
        });
        if (signal?.aborted) return;
        setRemoteRecords(result.records);
        setRemoteProvenance(result.provenance);
        setRemoteLoadState(result.loadState);
        setRemoteMessage(result.message ?? null);
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [workspaceMode, preferences.apiBaseUrlDraft],
  );

  useEffect(() => {
    refreshLocalDrafts();
  }, [refreshLocalDrafts]);

  useEffect(() => {
    const controller = new AbortController();
    void refreshRemoteRecords(controller.signal);
    return () => controller.abort();
  }, [refreshRemoteRecords]);

  const allRecords = useMemo<RegistryExperimentRecord[]>(() => {
    const mappedDrafts = localDrafts.map(mapLocalDraftToRegistryRecord);
    return [...remoteRecords, ...mappedDrafts];
  }, [remoteRecords, localDrafts]);

  const filteredRecords = useMemo(
    () => filterAndSortRegistryRecords(allRecords, filters),
    [allRecords, filters],
  );

  const selectedRecord = useMemo(() => {
    if (!selectedKey) return filteredRecords[0] ?? null;
    return (
      allRecords.find((rec) => `${rec.source}:${rec.id}` === selectedKey) ??
      filteredRecords[0] ??
      null
    );
  }, [allRecords, filteredRecords, selectedKey]);

  const overallProvenance = useMemo(() => {
    if (workspaceMode === WorkspaceMode.DEMO_FIXTURES) return DataProvenance.DEMO_FIXTURE;
    if (remoteProvenance === DataProvenance.BACKEND_VERIFIED) {
      return DataProvenance.BACKEND_VERIFIED;
    }
    return DataProvenance.UNAVAILABLE;
  }, [workspaceMode, remoteProvenance]);

  const handleRenameLocalDraft = (localDraftId: string, newTitle: string) => {
    const next = renameExperimentDraft(localDrafts, localDraftId, newTitle);
    const saved = saveLocalExperimentDrafts(next);
    if (!saved.ok) {
      pushToast({
        title: 'Unable to rename draft',
        description: saved.error,
        tone: 'failure',
      });
      return;
    }
    setLocalDrafts(next);
    pushToast({
      title: 'Local draft renamed',
      description: `Updated title to "${newTitle}".`,
      tone: 'verified',
    });
  };

  const handleDeleteLocalDraft = (localDraftId: string) => {
    const next = deleteExperimentDraft(localDrafts, localDraftId);
    const saved = saveLocalExperimentDrafts(next);
    if (!saved.ok) {
      pushToast({
        title: 'Unable to delete draft',
        description: saved.error,
        tone: 'failure',
      });
      return;
    }
    setLocalDrafts(next);
    if (selectedKey === `local_draft:${localDraftId}`) {
      setSelectedKey(null);
    }
    pushToast({
      title: 'Local draft deleted',
      description: 'Removed draft from browser local storage.',
      tone: 'neutral',
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="SYSTEM"
        metadata={
          <>
            <span>F8 Registry</span>
            <span aria-hidden="true">·</span>
            <span>Read-only remote history &amp; local draft manager</span>
          </>
        }
        title="Experiment Registry"
        description="Search and inspect experiment configurations, reproducibility metadata, provenance states, and associated research modules. Browser-local drafts remain clearly separated from backend and demonstration records."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <BackendConnectionIndicator status={backendStatus} />
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              disabled={loading}
              onClick={() => {
                refreshLocalDrafts();
                void refreshRemoteRecords();
              }}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {workspaceMode === WorkspaceMode.DEMO_FIXTURES && (
        <Card className="border-[#F59E0B]/40 bg-[#F59E0B]/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#FDE68A]">
              <StatusBadge tone="uncertainty" label="DEMO_FIXTURE" />
              <span>
                Showing synthetic demonstration registry entries alongside any browser-local drafts.
                No solver versions, commit SHAs, or backend executions are fabricated.
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={exitDemoMode}>
              Exit demo mode
            </Button>
          </CardContent>
        </Card>
      )}

      {workspaceMode === WorkspaceMode.FRONTEND_PREVIEW && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="space-y-0.5 text-xs text-[#CBD5E1]">
              <div className="flex items-center gap-2 font-medium text-[#F1F5F9]">
                <StatusBadge tone="neutral" label="FRONTEND_PREVIEW" />
                <span>Backend registry not connected</span>
              </div>
              <p className="text-[#94A3B8]">
                {remoteMessage ??
                  'Only browser-local drafts saved from Stress Test Lab appear here unless you connect a FastAPI backend or load demonstration fixtures.'}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={enterDemoMode}
            >
              Load Demonstration Fixtures
            </Button>
          </CardContent>
        </Card>
      )}

      {workspaceMode === WorkspaceMode.LIVE_BACKEND &&
        (remoteLoadState === 'failed' || remoteLoadState === 'unavailable') && (
          <DataStateNotice
            loadState={remoteLoadState}
            provenance={remoteProvenance}
            description={
              remoteMessage ??
              'Unable to load experiment history from the configured FastAPI backend. No demonstration fixtures were substituted.'
            }
          />
        )}

      {draftWarning && (
        <Card className="border-[#F59E0B]/40">
          <CardContent className="py-3 text-xs text-[#FDE68A]">{draftWarning}</CardContent>
        </Card>
      )}

      <RegistryMetricsRow records={allRecords} overallProvenance={overallProvenance} />

      {allRecords.length === 0 ? (
        <EmptyState
          icon={<Database className="h-5 w-5" aria-hidden="true" />}
          title="No experiments registered"
          description="No remote backend runs or browser-local experiment drafts are currently available. Save a draft in Stress Test Lab, connect the FastAPI backend in System Settings, or load synthetic demonstration fixtures to inspect the registry workflow."
          action={
            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={enterDemoMode}
            >
              Load Demonstration Fixtures
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          <RegistryTable
            records={filteredRecords}
            filters={filters}
            onFiltersChange={setFilters}
            selectedId={selectedRecord?.id ?? null}
            onSelectRecord={(rec) => setSelectedKey(`${rec.source}:${rec.id}`)}
          />

          <RegistryDetailInspector
            record={selectedRecord}
            onExport={(rec) => setExportRecord(rec)}
            onRenameLocalDraft={handleRenameLocalDraft}
            onDeleteLocalDraft={handleDeleteLocalDraft}
          />
        </div>
      )}

      <RegistryExportDialog
        record={exportRecord}
        onClose={() => setExportRecord(null)}
        onDownloaded={(filename) =>
          pushToast({
            title: 'Export downloaded',
            description: `Saved credential-free snapshot to ${filename}.`,
            tone: 'verified',
          })
        }
      />
    </div>
  );
}
