import { useMemo, useState } from 'react';
import { Download, FolderOpen, RotateCcw, Save } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  PageHeader,
  StatusBadge,
  Tabs,
  useToast,
} from '../../components/ui';
import {
  BUNDLED_POLICY_TEMPLATES,
  createDefaultExperimentConfig,
  DEMO_EXPERIMENT_RUNS,
} from '../../fixtures';
import { useAppState } from '../../state';
import {
  DataProvenance,
  ExecutionMonitorSnapshot,
  ExperimentConfig,
  ExperimentLifecycleState,
  ExperimentValidationIssue,
  WorkspaceMode,
} from '../../types';
import {
  buildExecutionReadiness,
  computeBudgetSummary,
  createLocalDraftId,
  deleteExperimentDraft,
  loadLocalExperimentDrafts,
  loadLocalPolicyDrafts,
  renameExperimentDraft,
  saveLocalExperimentDrafts,
  serializeExperimentConfigExport,
  upsertExperimentDraft,
  validateExperimentConfig,
} from '../../utils';
import { BudgetControllerSection } from './components/BudgetControllerSection';
import { CaseQueuePanel } from './components/CaseQueuePanel';
import { ConfigSummarySidebar } from './components/ConfigSummarySidebar';
import { EventLogPanel } from './components/EventLogPanel';
import { ExecutionMonitorPanel } from './components/ExecutionMonitorPanel';
import { LoadExperimentDialog } from './components/LoadExportDialogs';
import { ModelConfigSection } from './components/ModelConfigSection';
import { MutationCategoriesSection } from './components/MutationCategoriesSection';
import { PolicySelectionSection } from './components/PolicySelectionSection';
import { PromptInspectorSection } from './components/PromptInspectorSection';
import { StrategyAndDatasetSection } from './components/StrategyAndDatasetSection';
import { ExperimentIdentitySection } from './components/ExperimentIdentitySection';

const UNAVAILABLE_MONITOR: ExecutionMonitorSnapshot = {
  experimentId: null,
  lifecycleState: ExperimentLifecycleState.DRAFT,
  startedAtIso: null,
  endedAtIso: null,
  generatedCaseCount: null,
  targetModelCalls: null,
  auxiliaryModelCalls: null,
  solverInvocations: null,
  scoredCaseCount: null,
  incorrectVerdictCount: null,
  unscoredOutcomeCount: null,
  retryCount: null,
  remainingCallBudget: null,
  elapsedSeconds: null,
  provenance: DataProvenance.UNAVAILABLE,
  supportsPauseResume: null,
};

export function StressTestLabPage() {
  const { backendStatus, workspaceMode, systemCapabilities } = useAppState();
  const { pushToast } = useToast();

  const [initialDraftLoad] = useState(() => loadLocalExperimentDrafts());
  const [drafts, setDrafts] = useState<ExperimentConfig[]>(initialDraftLoad.drafts);
  const [storageWarning, setStorageWarning] = useState<string | undefined>(
    initialDraftLoad.warning,
  );
  const [policyDraftLoad] = useState(() => loadLocalPolicyDrafts());

  const [config, setConfig] = useState<ExperimentConfig>(() =>
    createDefaultExperimentConfig(),
  );
  const [activeConfigTab, setActiveConfigTab] = useState('identity');
  const [activeMonitorTab, setActiveMonitorTab] = useState('cases');
  const [loadDialogOpen, setLoadDialogOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const isDemoMode = workspaceMode === WorkspaceMode.DEMO_FIXTURES;
  const [selectedDemoId, setSelectedDemoId] = useState(DEMO_EXPERIMENT_RUNS[0]!.id);
  const [playbackStepIndex, setPlaybackStepIndex] = useState(0);

  const activeDemoFixture = useMemo(
    () =>
      DEMO_EXPERIMENT_RUNS.find((item) => item.id === selectedDemoId) ??
      DEMO_EXPERIMENT_RUNS[0]!,
    [selectedDemoId],
  );

  const playbackSteps = activeDemoFixture.playbackSteps ?? [];
  const activePlayback =
    playbackSteps.length > 0 ? playbackSteps[Math.min(playbackStepIndex, playbackSteps.length - 1)] : null;

  const activeMonitor: ExecutionMonitorSnapshot = isDemoMode
    ? (activePlayback?.monitor ?? activeDemoFixture.monitor)
    : UNAVAILABLE_MONITOR;

  const activeCases = isDemoMode
    ? activePlayback
      ? activeDemoFixture.cases.slice(0, activePlayback.visibleCaseCount)
      : activeDemoFixture.cases
    : [];

  const activeEvents = isDemoMode
    ? activePlayback
      ? activeDemoFixture.events.slice(0, activePlayback.visibleEventCount)
      : activeDemoFixture.events
    : [];

  const validation = useMemo(
    () => validateExperimentConfig(config, { backendStatus, systemCapabilities }),
    [config, backendStatus, systemCapabilities],
  );
  const budgetSummary = useMemo(() => computeBudgetSummary(config), [config]);
  const readiness = useMemo(
    () => buildExecutionReadiness(config, validation, { backendStatus, systemCapabilities }),
    [config, validation, backendStatus, systemCapabilities],
  );

  const persistDrafts = (nextDrafts: ExperimentConfig[]) => {
    setDrafts(nextDrafts);
    const saved = saveLocalExperimentDrafts(nextDrafts);
    if (!saved.ok) {
      setStorageWarning(saved.error);
      pushToast({
        title: 'Local storage warning',
        description: saved.error,
        tone: 'uncertainty',
      });
    } else {
      setStorageWarning(undefined);
    }
  };

  const handleSaveDraft = () => {
    const updated: ExperimentConfig = {
      ...config,
      backendExperimentId: null,
      provenance:
        config.provenance === 'imported_unverified' ? 'imported_unverified' : 'local_draft',
      updatedAtIso: new Date().toISOString(),
    };
    const nextDrafts = upsertExperimentDraft(drafts, updated);
    persistDrafts(nextDrafts);
    setConfig(updated);
    setIsDirty(false);
    pushToast({
      title: 'Configuration saved locally',
      description: 'Stored in browser-local storage only (not persisted to a backend).',
      tone: 'verified',
    });
  };

  const handleExportConfig = () => {
    const json = serializeExperimentConfigExport(config);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${config.localDraftId}.experiment.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast({
      title: 'Configuration exported',
      description: `${config.localDraftId}.experiment.json downloaded (credentials excluded).`,
      tone: 'verified',
    });
  };

  const handleReset = () => {
    const fresh = createDefaultExperimentConfig();
    setConfig(fresh);
    setIsDirty(false);
    setResetConfirmOpen(false);
    pushToast({
      title: 'Configuration reset',
      description: 'Loaded a fresh browser-local draft with conservative defaults.',
      tone: 'neutral',
    });
  };

  const handleJumpToSection = (section: ExperimentValidationIssue['fieldSection']) => {
    switch (section) {
      case 'identity':
        setActiveConfigTab('identity');
        break;
      case 'policy':
        setActiveConfigTab('policy');
        break;
      case 'model':
        setActiveConfigTab('model');
        break;
      case 'strategy':
      case 'dataset':
        setActiveConfigTab('strategy');
        break;
      case 'mutations':
        setActiveConfigTab('mutations');
        break;
      case 'budget':
        setActiveConfigTab('budget');
        break;
      default:
        break;
    }
  };

  const updateConfig = (patch: Partial<ExperimentConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch, updatedAtIso: new Date().toISOString() }));
    setIsDirty(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="REASONING DISCOVERY"
        metadata={
          <>
            <StatusBadge
              tone={
                config.provenance === 'imported_unverified' ? 'uncertainty' : 'neutral'
              }
              label={
                config.provenance === 'imported_unverified'
                  ? 'Imported draft (unverified)'
                  : 'Browser-local draft'
              }
            />
            {isDemoMode && (
              <>
                <span aria-hidden="true">·</span>
                <StatusBadge tone="uncertainty" label="Monitor: DEMO_FIXTURE" />
              </>
            )}
            {isDirty && (
              <>
                <span aria-hidden="true">·</span>
                <StatusBadge tone="uncertainty" label="Unsaved local changes" />
              </>
            )}
          </>
        }
        title="Stress Test Lab"
        description="Configure controlled experiments to expose GenAI reasoning failures."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLoadDialogOpen(true)}
              leadingIcon={<FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Load Configuration
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleSaveDraft}
              leadingIcon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Save Configuration
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportConfig}
              leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Export Configuration
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setResetConfirmOpen(true)}
              leadingIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Reset Configuration
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px] items-start">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Experiment Configuration</CardTitle>
            <CardDescription>
              Author reproducible experiment drafts using immutable policy snapshots, explicit
              resource ceilings, and ground-truth-free prompt previews.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs
              ariaLabel="Experiment configuration sections"
              activeId={activeConfigTab}
              onChange={setActiveConfigTab}
              items={[
                {
                  id: 'identity',
                  label: 'Identity',
                  content: (
                    <ExperimentIdentitySection config={config} onChange={updateConfig} />
                  ),
                },
                {
                  id: 'policy',
                  label: 'Policy Snapshot',
                  content: (
                    <PolicySelectionSection
                      templates={BUNDLED_POLICY_TEMPLATES}
                      localDrafts={policyDraftLoad.drafts}
                      snapshot={config.policySnapshot}
                      onSelectSnapshot={(policySnapshot) => updateConfig({ policySnapshot })}
                    />
                  ),
                },
                {
                  id: 'model',
                  label: 'Target Model',
                  content: (
                    <ModelConfigSection
                      modelConfig={config.modelConfig}
                      onChange={(patch) =>
                        updateConfig({ modelConfig: { ...config.modelConfig, ...patch } })
                      }
                    />
                  ),
                },
                {
                  id: 'strategy',
                  label: 'Strategy & Dataset',
                  content: (
                    <StrategyAndDatasetSection
                      strategy={config.strategy}
                      dataset={config.dataset}
                      onChangeStrategy={(strategy) => updateConfig({ strategy })}
                      onChangeDataset={(dataset) => updateConfig({ dataset })}
                    />
                  ),
                },
                {
                  id: 'mutations',
                  label: `Mutations (${budgetSummary.enabledCategoryCount})`,
                  content: (
                    <MutationCategoriesSection
                      policy={config.policySnapshot?.policy ?? null}
                      categories={config.mutationCategories}
                      onChange={(mutationCategories) => updateConfig({ mutationCategories })}
                    />
                  ),
                },
                {
                  id: 'budget',
                  label: 'Budget',
                  content: (
                    <BudgetControllerSection
                      budget={config.budget}
                      requestedCaseCount={config.dataset.requestedCaseCount}
                      matchedBudgetComparison={config.strategy.matchedBudgetComparison}
                      onChange={(patch) =>
                        updateConfig({ budget: { ...config.budget, ...patch } })
                      }
                    />
                  ),
                },
                {
                  id: 'prompt',
                  label: 'Prompt Inspector',
                  content: (
                    <PromptInspectorSection
                      policy={config.policySnapshot?.policy ?? null}
                    />
                  ),
                },
              ]}
            />
          </CardContent>
        </Card>

        <ConfigSummarySidebar
          summary={budgetSummary}
          validation={validation}
          readiness={readiness}
          onJumpToSection={handleJumpToSection}
        />
      </div>

      <section aria-label="Execution monitoring workspace" className="space-y-5">
        <ExecutionMonitorPanel
          monitor={activeMonitor}
          isDemoMode={isDemoMode}
          demoFixtures={DEMO_EXPERIMENT_RUNS}
          selectedDemoId={selectedDemoId}
          onSelectDemo={(id) => {
            setSelectedDemoId(id);
            setPlaybackStepIndex(0);
          }}
          playbackStepIndex={playbackStepIndex}
          maxPlaybackSteps={playbackSteps.length}
          onStepPlayback={() =>
            setPlaybackStepIndex((idx) => Math.min(playbackSteps.length - 1, idx + 1))
          }
          onResetPlayback={() => setPlaybackStepIndex(0)}
        />

        <Card>
          <CardHeader>
            <CardTitle>Case Queue & Experiment Event Log</CardTitle>
            <CardDescription>
              Honest unavailable states when disconnected; isolated illustrative records when
              Demonstration Mode is explicitly active.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs
              ariaLabel="Execution inspection views"
              activeId={activeMonitorTab}
              onChange={setActiveMonitorTab}
              items={[
                {
                  id: 'cases',
                  label: `Case Queue (${activeCases.length})`,
                  content: <CaseQueuePanel cases={activeCases} />,
                },
                {
                  id: 'events',
                  label: `Event Log (${activeEvents.length})`,
                  content: <EventLogPanel events={activeEvents} />,
                },
              ]}
            />
          </CardContent>
        </Card>
      </section>

      <LoadExperimentDialog
        open={loadDialogOpen}
        onClose={() => setLoadDialogOpen(false)}
        drafts={drafts}
        storageWarning={storageWarning}
        onLoadDraft={(draft) => {
          setConfig(JSON.parse(JSON.stringify(draft)) as ExperimentConfig);
          setIsDirty(false);
          pushToast({
            title: 'Loaded local draft',
            description: `"${draft.name}" loaded from browser-local storage.`,
            tone: 'info',
          });
        }}
        onRenameDraft={(id, newName) => {
          persistDrafts(renameExperimentDraft(drafts, id, newName));
          if (config.localDraftId === id && newName.trim()) {
            setConfig((prev) => ({ ...prev, name: newName.trim() }));
          }
        }}
        onDuplicateDraft={(draft) => {
          const copy: ExperimentConfig = {
            ...(JSON.parse(JSON.stringify(draft)) as ExperimentConfig),
            localDraftId: createLocalDraftId('exp-copy'),
            backendExperimentId: null,
            name: `${draft.name} (Copy)`,
            provenance: 'local_draft',
            updatedAtIso: new Date().toISOString(),
          };
          persistDrafts(upsertExperimentDraft(drafts, copy));
          pushToast({
            title: 'Draft duplicated',
            description: `Saved "${copy.name}" locally.`,
            tone: 'verified',
          });
        }}
        onDeleteDraft={(id) => {
          persistDrafts(deleteExperimentDraft(drafts, id));
          pushToast({
            title: 'Local draft deleted',
            description: 'Removed from browser-local storage.',
            tone: 'neutral',
          });
        }}
        onImportConfig={(imported) => {
          persistDrafts(upsertExperimentDraft(drafts, imported));
          setConfig(imported);
          setIsDirty(false);
          pushToast({
            title: 'Configuration imported',
            description: 'Stored as an unverified browser-local draft.',
            tone: 'uncertainty',
          });
        }}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={handleReset}
        title="Reset experiment configuration?"
        description="Replaces unsaved edits in the editor with a fresh conservative draft. Saved browser-local drafts remain intact."
        confirmLabel="Reset configuration"
      />
    </div>
  );
}
