import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Download, Minimize2 } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  StatusBadge,
} from '../../components/ui';
import { loadAdaptiveComparisons } from '../../services';
import { useAppState } from '../../state';
import {
  AdaptiveComparisonRecord,
  DataProvenance,
  WorkspaceMode,
} from '../../types';
import {
  computeAdaptiveArenaMetrics,
  validateMatchedBudgetComparison,
} from '../../utils';
import { AdaptiveDecisionHistory } from './components/AdaptiveDecisionHistory';
import { AdaptiveExportDialog } from './components/AdaptiveExportDialog';
import { AdaptiveMetricsRow } from './components/AdaptiveMetricsRow';
import { CategoryEffectivenessPanel } from './components/CategoryEffectivenessPanel';
import { CumulativeDiscoveryChart } from './components/CumulativeDiscoveryChart';
import { MatchedBudgetPanel } from './components/MatchedBudgetPanel';

export function AdaptiveArenaPage() {
  const { workspaceMode, preferences, enterDemoMode } = useAppState();
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<readonly AdaptiveComparisonRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [provenance, setProvenance] = useState<DataProvenance>(DataProvenance.UNAVAILABLE);
  const [message, setMessage] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMessage(null);

    void loadAdaptiveComparisons({
      workspaceMode,
      apiBaseUrl: preferences.apiBaseUrlDraft,
    }).then((res) => {
      if (cancelled) return;
      setRecords(res.records);
      setProvenance(res.provenance);
      setMessage(res.message ?? null);
      setSelectedId((curr) =>
        curr && res.records.some((r) => r.comparisonId === curr)
          ? curr
          : (res.records[0]?.comparisonId ?? ''),
      );
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [workspaceMode, preferences.apiBaseUrlDraft]);

  const selectedRecord = useMemo(
    () => records.find((r) => r.comparisonId === selectedId) ?? null,
    [records, selectedId],
  );

  const validation = useMemo(
    () => (selectedRecord ? validateMatchedBudgetComparison(selectedRecord) : null),
    [selectedRecord],
  );

  const metrics = useMemo(
    () =>
      selectedRecord && validation
        ? computeAdaptiveArenaMetrics(selectedRecord, validation)
        : [],
    [selectedRecord, validation],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="ADAPTIVE SEARCH COMPARISON"
        title="Adaptive Arena"
        description="Evaluate whether evidence-guided adaptive search discovers unique GenAI reasoning failures more efficiently than uniform random testing under strictly matched budgets."
        metadata={
          <StatusBadge
            tone={
              provenance === DataProvenance.DEMO_FIXTURE
                ? 'uncertainty'
                : provenance === DataProvenance.BACKEND_VERIFIED
                  ? 'verified'
                  : 'neutral'
            }
            label={
              provenance === DataProvenance.DEMO_FIXTURE
                ? 'DEMO_FIXTURE — not executed'
                : provenance === DataProvenance.BACKEND_VERIFIED
                  ? 'Backend verified'
                  : 'Disconnected / unavailable'
            }
          />
        }
        actions={
          <>
            {records.length > 0 && (
              <Select
                label="Comparison pair"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                options={records.map((r) => ({
                  value: r.comparisonId,
                  label: r.title,
                }))}
                className="h-9 w-auto max-w-[300px] text-xs"
              />
            )}
            <Link
              to="/minimizer"
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#11151D] px-3 text-xs font-medium text-[#F1F5F9] hover:bg-[#171C26] transition-colors"
            >
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              Failure Minimizer
            </Link>
            <Button
              variant="secondary"
              size="sm"
              disabled={!selectedRecord}
              onClick={() => setExportOpen(true)}
              leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
            >
              Export Comparison
            </Button>
          </>
        }
      />

      {workspaceMode === WorkspaceMode.DEMO_FIXTURES && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#4D3B18] bg-[#1D180F] px-4 py-3 text-xs text-[#FDE68A]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#FBBF24]" aria-hidden="true" />
            <span>
              <strong>DEMONSTRATION DATA</strong> — Illustrative matched-budget comparison curves
              and reweighting decisions only. No adaptive search or model calls executed.
            </span>
          </div>
          <StatusBadge tone="uncertainty" label="DEMO_FIXTURE" mono />
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading adaptive comparisons..." />
      ) : !selectedRecord || !validation ? (
        <Card padding="lg">
          <EmptyState
            title="No adaptive comparison sessions available"
            description={
              message ??
              'Connect a FastAPI backend with matched-budget Random vs. Adaptive runs, or explicitly activate Demonstration Mode to inspect illustrative fixtures.'
            }
            action={
              workspaceMode === WorkspaceMode.FRONTEND_PREVIEW ? (
                <Button variant="primary" size="sm" onClick={enterDemoMode}>
                  Load Demonstration Fixtures
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          <Card padding="md" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                {selectedRecord.title}
              </h2>
              <span className="font-mono text-xs text-[#94A3B8]">
                {selectedRecord.comparisonId}
              </span>
            </div>
            <p className="text-xs text-[#CBD5E1] leading-relaxed">
              {selectedRecord.description}
            </p>
          </Card>

          <AdaptiveMetricsRow metrics={metrics} />

          <MatchedBudgetPanel
            validation={validation}
            randomLabel={selectedRecord.randomArm.label}
            adaptiveLabel={selectedRecord.adaptiveArm.label}
          />

          <CumulativeDiscoveryChart
            record={selectedRecord}
            isValidComparison={validation.isValidForComparison}
          />

          <CategoryEffectivenessPanel items={selectedRecord.categoryEffectiveness} />

          <AdaptiveDecisionHistory events={selectedRecord.decisionHistory} />

          {selectedRecord.notes.length > 0 && (
            <Card padding="md" className="space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
                Methodological Notes
              </div>
              <ul className="list-disc pl-4 space-y-1 text-xs text-[#CBD5E1]">
                {selectedRecord.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <AdaptiveExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        record={selectedRecord}
      />
    </div>
  );
}
