import { Pause, Play, SkipForward, Square } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Select,
  StatusBadge,
} from '../../../components/ui';
import { INTERFACE_PLAYBACK_LABEL } from '../../../fixtures';
import {
  DataProvenance,
  DemoExperimentRunFixture,
  ExecutionMonitorSnapshot,
  ExperimentLifecycleState,
} from '../../../types';
import {
  formatElapsedSeconds,
  formatOptionalCount,
  getAllowedNextStates,
  LIFECYCLE_STATE_META,
} from '../../../utils';

export interface ExecutionMonitorPanelProps {
  monitor: ExecutionMonitorSnapshot;
  isDemoMode: boolean;
  demoFixtures: readonly DemoExperimentRunFixture[];
  selectedDemoId: string;
  onSelectDemo: (id: string) => void;
  playbackStepIndex: number;
  maxPlaybackSteps: number;
  onStepPlayback: () => void;
  onResetPlayback: () => void;
}

export function ExecutionMonitorPanel({
  monitor,
  isDemoMode,
  demoFixtures,
  selectedDemoId,
  onSelectDemo,
  playbackStepIndex,
  maxPlaybackSteps,
  onStepPlayback,
  onResetPlayback,
}: ExecutionMonitorPanelProps) {
  const meta = LIFECYCLE_STATE_META[monitor.lifecycleState];
  const nextStates = getAllowedNextStates(monitor.lifecycleState);
  const pauseSupported = Boolean(monitor.supportsPauseResume);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Execution Monitor</CardTitle>
            <StatusBadge tone={meta.tone} label={meta.label} mono />
            <StatusBadge
              tone={monitor.provenance === DataProvenance.DEMO_FIXTURE ? 'uncertainty' : 'neutral'}
              label={
                monitor.provenance === DataProvenance.DEMO_FIXTURE
                  ? 'DEMO_FIXTURE'
                  : 'Unavailable (preview)'
              }
            />
          </div>
          <CardDescription>{meta.description}</CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled
            leadingIcon={<Pause className="h-3.5 w-3.5" aria-hidden="true" />}
            title={
              pauseSupported
                ? 'Pause requires confirmed backend connection.'
                : 'Pause/resume is not confirmed supported for this provider or strategy.'
            }
          >
            Pause
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled
            leadingIcon={<Play className="h-3.5 w-3.5" aria-hidden="true" />}
            title="Resume requires confirmed backend connection."
          >
            Resume
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled
            leadingIcon={<Square className="h-3.5 w-3.5" aria-hidden="true" />}
            title="Cancellation request requires an active backend experiment."
          >
            Request Cancel
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isDemoMode && (
          <div className="rounded-[6px] border border-[#4D3B18] bg-[#1D180F] p-3 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="w-full max-w-md">
              <Select
                label="Demonstration snapshot fixture (isolated DEMO_FIXTURE)"
                value={selectedDemoId}
                options={demoFixtures.map((fixture) => ({
                  value: fixture.id,
                  label: fixture.title,
                }))}
                onChange={(e) => onSelectDemo(e.target.value)}
              />
            </div>

            {maxPlaybackSteps > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="uncertainty" label={INTERFACE_PLAYBACK_LABEL} />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onStepPlayback}
                  disabled={playbackStepIndex >= maxPlaybackSteps - 1}
                  leadingIcon={<SkipForward className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Step Playback ({playbackStepIndex + 1}/{maxPlaybackSteps})
                </Button>
                <Button variant="ghost" size="sm" onClick={onResetPlayback}>
                  Reset Snapshot
                </Button>
              </div>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-7 text-xs">
          <MonitorCell label="Experiment ID" value={monitor.experimentId ?? '—'} mono />
          <MonitorCell label="Lifecycle" value={monitor.lifecycleState} mono />
          <MonitorCell label="Started" value={monitor.startedAtIso ? monitor.startedAtIso.slice(11, 19) + 'Z' : '—'} mono />
          <MonitorCell label="Ended" value={monitor.endedAtIso ? monitor.endedAtIso.slice(11, 19) + 'Z' : '—'} mono />
          <MonitorCell label="Elapsed" value={formatElapsedSeconds(monitor.elapsedSeconds)} mono />
          <MonitorCell label="Generated cases" value={formatOptionalCount(monitor.generatedCaseCount)} mono />
          <MonitorCell label="Target calls" value={formatOptionalCount(monitor.targetModelCalls)} mono />
          <MonitorCell label="Auxiliary calls" value={formatOptionalCount(monitor.auxiliaryModelCalls)} mono />
          <MonitorCell label="Solver invocations" value={formatOptionalCount(monitor.solverInvocations)} mono />
          <MonitorCell label="Scored cases" value={formatOptionalCount(monitor.scoredCaseCount)} mono />
          <MonitorCell label="Incorrect verdicts" value={formatOptionalCount(monitor.incorrectVerdictCount)} mono />
          <MonitorCell label="Unscored outcomes" value={formatOptionalCount(monitor.unscoredOutcomeCount)} mono />
          <MonitorCell label="Retry count" value={formatOptionalCount(monitor.retryCount)} mono />
          <MonitorCell label="Remaining budget" value={formatOptionalCount(monitor.remainingCallBudget)} mono />
        </dl>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
          <span>Allowed next lifecycle transitions:</span>
          {nextStates.length === 0 ? (
            <span className="font-mono text-[#CBD5E1]">Terminal state</span>
          ) : (
            nextStates.map((state: ExperimentLifecycleState) => (
              <span
                key={state}
                className="rounded-[4px] border border-[#252C38] bg-[#090B10] px-1.5 py-0.5 font-mono text-[#CBD5E1]"
              >
                {state}
              </span>
            ))
          )}
          <span className="ml-auto text-[#8294AD]">
            Unavailable values display as — (never coerced to 0).
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

function MonitorCell({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-[4px] border border-[#252C38] bg-[#090B10] px-2.5 py-2">
      <dt className="text-[11px] text-[#94A3B8] truncate">{label}</dt>
      <dd
        className={`mt-0.5 text-sm text-[#F1F5F9] tabular-nums truncate ${mono ? 'font-mono' : ''}`}
      >
        {value}
      </dd>
    </div>
  );
}
