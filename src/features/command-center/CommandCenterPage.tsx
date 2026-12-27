import { Link } from 'react-router-dom';
import { Eye, FlaskConical, RefreshCw, Unplug } from 'lucide-react';
import {
  Button,
  PageHeader,
  StatusBadge,
  useToast,
} from '../../components/ui';
import { getReasoningSpotlightExample } from '../../services';
import { useAppState } from '../../state';
import { BackendConnectionStatus, WorkspaceMode } from '../../types';
import { PROVENANCE_META, WORKSPACE_MODE_LABEL } from '../../utils';
import { AdaptiveDiscoveryPanel } from './components/AdaptiveDiscoveryPanel';
import { CommandCenterMetricCard } from './components/CommandCenterMetricCard';
import { CorrectionTransferPanel } from './components/CorrectionTransferPanel';
import { FailureDistributionPanel } from './components/FailureDistributionPanel';
import { FormalReasoningSpotlight } from './components/FormalReasoningSpotlight';
import { RecentFailuresPanel } from './components/RecentFailuresPanel';
import { ResearchPipeline } from './components/ResearchPipeline';
import { SystemReadinessPanel } from './components/SystemReadinessPanel';
import { VerdictPerformancePanel } from './components/VerdictPerformancePanel';

export function CommandCenterPage() {
  const {
    workspaceMode,
    backendStatus,
    enterDemoMode,
    exitDemoMode,
    experiments,
    selectedExperimentId,
    selectExperiment,
    commandCenterSummary,
    commandCenterLoadState,
    commandCenterError,
    refreshCommandCenter,
    systemCapabilities,
    selectedFailureFixtureId,
    setSelectedFailureFixtureId,
  } = useAppState();
  const { pushToast } = useToast();

  const spotlightExample = getReasoningSpotlightExample();
  const provenanceMeta = PROVENANCE_META[commandCenterSummary.provenance];

  const handleRefresh = async () => {
    const outcome = await refreshCommandCenter();
    if (outcome === 'preview_unavailable') {
      pushToast({
        title: 'Backend not connected',
        description:
          'No live FastAPI backend is connected. Refresh did not retrieve live results.',
        tone: 'neutral',
      });
    } else if (outcome === 'demo_reloaded') {
      pushToast({
        title: 'Demonstration fixture reloaded',
        description: 'Illustrative synthetic preview only — no solver or model execution occurred.',
        tone: 'uncertainty',
      });
    } else if (outcome === 'backend_loaded') {
      pushToast({
        title: 'Experiment summary refreshed',
        tone: 'verified',
      });
    } else {
      pushToast({
        title: 'Unable to refresh backend data',
        description: 'Check backend connectivity in System Settings.',
        tone: 'failure',
      });
    }
  };

  const handleSelectExperiment = (value: string) => {
    if (value === '__enter_demo__') {
      enterDemoMode();
      pushToast({
        title: 'Demonstration mode activated',
        description:
          'Viewing isolated synthetic fixtures. No model or solver execution has occurred.',
        tone: 'uncertainty',
      });
      return;
    }

    if (value === '__exit_demo__') {
      exitDemoMode();
      pushToast({
        title: 'Returned to frontend preview',
        description: 'Demonstration fixtures cleared.',
        tone: 'neutral',
      });
      return;
    }

    selectExperiment(value);
  };

  const currentSelectValue =
    workspaceMode === WorkspaceMode.DEMO_FIXTURES
      ? selectedExperimentId ?? experiments[0]?.id ?? ''
      : workspaceMode === WorkspaceMode.LIVE_BACKEND
        ? selectedExperimentId ?? ''
        : '';

  return (
    <div className="space-y-6">
      {/* Section 4: Command Center Header */}
      <PageHeader
        sectionLabel="RESEARCH OVERVIEW"
        metadata={
          <>
            <span>{WORKSPACE_MODE_LABEL[workspaceMode]}</span>
            <span aria-hidden="true">·</span>
            <StatusBadge
              tone={provenanceMeta.tone}
              label={
                workspaceMode === WorkspaceMode.DEMO_FIXTURES
                  ? 'Demonstration fixture'
                  : workspaceMode === WorkspaceMode.LIVE_BACKEND
                    ? 'Backend result'
                    : 'No backend data'
              }
            />
          </>
        }
        title="Command Center"
        description="Monitor, investigate and quantify GenAI reasoning reliability."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="experiment-selector" className="sr-only">
                Select experiment or workspace source
              </label>
              <select
                id="experiment-selector"
                value={currentSelectValue}
                onChange={(event) => handleSelectExperiment(event.target.value)}
                aria-label="Select experiment or demonstration fixture"
                className="h-9 max-w-[270px] rounded-[6px] border border-[#252C38] bg-[#11151D] px-3 text-xs text-[#F1F5F9] focus:border-[#8B5CF6] cursor-pointer"
              >
                {workspaceMode === WorkspaceMode.FRONTEND_PREVIEW && (
                  <>
                    <option value="">No backend experiments available</option>
                    <option value="__enter_demo__">
                      Load demonstration fixtures (synthetic)
                    </option>
                  </>
                )}

                {workspaceMode === WorkspaceMode.DEMO_FIXTURES && (
                  <>
                    <optgroup label="Demonstration fixtures (synthetic)">
                      {experiments.map((exp) => (
                        <option key={exp.id} value={exp.id}>
                          [Demo] {exp.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Workspace mode">
                      <option value="__exit_demo__">Exit to frontend preview</option>
                    </optgroup>
                  </>
                )}

                {workspaceMode === WorkspaceMode.LIVE_BACKEND && (
                  <optgroup label="Backend experiments">
                    {experiments.length === 0 ? (
                      <option value="">No backend experiments returned</option>
                    ) : (
                      experiments.map((exp) => (
                        <option key={exp.id} value={exp.id}>
                          {exp.name}
                        </option>
                      ))
                    )}
                  </optgroup>
                )}
              </select>
            </div>

            <Button
              variant="secondary"
              size="md"
              onClick={() => void handleRefresh()}
              disabled={
                workspaceMode === WorkspaceMode.FRONTEND_PREVIEW &&
                backendStatus !== BackendConnectionStatus.CONNECTED
              }
              title={
                workspaceMode === WorkspaceMode.FRONTEND_PREVIEW
                  ? 'Backend not connected — live refresh is unavailable in frontend preview'
                  : 'Reload current data source'
              }
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Refresh
            </Button>

            <Link to="/stress-test">
              <Button
                variant="primary"
                size="md"
                leadingIcon={<FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                New Stress Test
              </Button>
            </Link>
          </div>
        }
      />

      {/* Explicit Frontend Preview vs Demonstration Mode switcher bar */}
      {workspaceMode === WorkspaceMode.FRONTEND_PREVIEW && (
        <div
          role="region"
          aria-label="Workspace mode status"
          className="flex flex-col gap-3 rounded-[8px] border border-[#252C38] bg-[#11151D] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[#252C38] bg-[#171C26] text-[#94A3B8]">
              <Unplug className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-medium text-[#F1F5F9]">
                Frontend preview active — backend not connected
              </p>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                {commandCenterSummary.dataOriginNotice}
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              enterDemoMode();
              pushToast({
                title: 'Demonstration mode activated',
                description:
                  'Viewing isolated synthetic fixtures. No model or solver execution has occurred.',
                tone: 'uncertainty',
              });
            }}
            leadingIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Preview demo fixtures
          </Button>
        </div>
      )}

      {/* Section 5: Research Pipeline */}
      <ResearchPipeline />

      {/* Section 6: Six Primary Research Metrics */}
      <section aria-labelledby="primary-metrics-heading" className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="primary-metrics-heading"
            className="font-display text-sm font-semibold text-[#F1F5F9]"
          >
            Primary Research Metrics
          </h2>
          <span className="text-xs text-[#94A3B8]">
            Em dash (—) denotes unavailable data, distinct from a genuine zero (0 / 0.0%)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 items-stretch">
          {commandCenterSummary.metrics.map((metric) => (
            <CommandCenterMetricCard
              key={metric.id}
              metric={metric}
              loadState={commandCenterLoadState}
              errorMessage={commandCenterError}
            />
          ))}
        </div>
      </section>

      {/* Section 7: Reasoning Reliability Analysis (Two-Panel) */}
      <section aria-label="Reasoning reliability analysis" className="grid grid-cols-1 gap-5 xl:grid-cols-2 items-stretch">
        <FailureDistributionPanel
          data={commandCenterSummary.failureDistribution}
          loadState={commandCenterLoadState}
          errorMessage={commandCenterError}
        />
        <VerdictPerformancePanel
          data={commandCenterSummary.verdictPerformance}
          loadState={commandCenterLoadState}
          errorMessage={commandCenterError}
        />
      </section>

      {/* Section 8 & 9: Adaptive Discovery + Correction & Transfer */}
      <section aria-label="Discovery and correction analysis" className="grid grid-cols-1 gap-5 xl:grid-cols-2 items-stretch">
        <AdaptiveDiscoveryPanel
          data={commandCenterSummary.discoveryComparison}
          loadState={commandCenterLoadState}
          errorMessage={commandCenterError}
        />
        <CorrectionTransferPanel
          data={commandCenterSummary.correctionTransfer}
          loadState={commandCenterLoadState}
          errorMessage={commandCenterError}
        />
      </section>

      {/* Section 10: Recent Failure Explorer */}
      <RecentFailuresPanel
        records={commandCenterSummary.recentFailures}
        loadState={commandCenterLoadState}
        errorMessage={commandCenterError}
        selectedCaseId={selectedFailureFixtureId}
        onSelectCase={(caseId) => {
          setSelectedFailureFixtureId(caseId);
          pushToast({
            title: `Selected ${caseId}`,
            description: 'Fixture identifier preserved for Failure Explorer.',
            tone: 'info',
          });
        }}
      />

      {/* Section 11 & 12: Formal Reasoning Spotlight + System Readiness */}
      <section aria-label="Methodology spotlight and system readiness" className="grid grid-cols-1 gap-5 xl:grid-cols-3 items-stretch">
        <div className="xl:col-span-2 flex flex-col">
          <FormalReasoningSpotlight example={spotlightExample} />
        </div>
        <SystemReadinessPanel capabilities={systemCapabilities} />
      </section>
    </div>
  );
}
