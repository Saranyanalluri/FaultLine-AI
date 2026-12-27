import { useMemo, useState } from 'react';
import { EmptyState, Select, StatusBadge } from '../../../components/ui';
import {
  DataProvenance,
  ExperimentEventRecord,
  ExperimentEventSeverity,
  ExperimentEventType,
} from '../../../types';

export interface EventLogPanelProps {
  events: readonly ExperimentEventRecord[];
}

const EVENT_TYPE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: 'all', label: 'All event types' },
  { value: 'experiment_queued', label: 'Experiment queued' },
  { value: 'experiment_started', label: 'Experiment started' },
  { value: 'case_generated', label: 'Case generated' },
  { value: 'model_request_started', label: 'Model request started' },
  { value: 'model_response_received', label: 'Model response received' },
  { value: 'solver_verification_completed', label: 'Solver verification completed' },
  { value: 'case_scored', label: 'Case scored' },
  { value: 'retry_scheduled', label: 'Retry scheduled' },
  { value: 'budget_exhausted', label: 'Budget exhausted' },
  { value: 'cancellation_requested', label: 'Cancellation requested' },
  { value: 'experiment_completed', label: 'Experiment completed' },
  { value: 'execution_error', label: 'Execution error' },
];

export function EventLogPanel({ events }: EventLogPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | ExperimentEventSeverity>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ExperimentEventType>('all');

  const filtered = useMemo(() => {
    return events.filter((evt) => {
      if (severityFilter !== 'all' && evt.severity !== severityFilter) return false;
      if (typeFilter !== 'all' && evt.eventType !== typeFilter) return false;
      return true;
    });
  }, [events, severityFilter, typeFilter]);

  if (events.length === 0) {
    return (
      <EmptyState
        title="No execution events recorded"
        description="No experiment has executed in this session. Event messages will appear here once connected to the Python backend or when inspecting isolated DEMO_FIXTURE snapshots."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 max-w-xl">
        <Select
          label="Filter by severity"
          value={severityFilter}
          options={[
            { value: 'all', label: 'All severities' },
            { value: 'info', label: 'Info' },
            { value: 'success', label: 'Success' },
            { value: 'warning', label: 'Warning' },
            { value: 'error', label: 'Error' },
          ]}
          onChange={(e) => setSeverityFilter(e.target.value as 'all' | ExperimentEventSeverity)}
        />
        <Select
          label="Filter by event type"
          value={typeFilter}
          options={EVENT_TYPE_OPTIONS}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | ExperimentEventType)}
        />
      </div>

      <p className="text-[11px] text-[#94A3B8]">
        All event messages are rendered strictly as untrusted plain text (HTML/script content is
        never executed).
      </p>

      <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
        <table className="w-full min-w-[740px] border-collapse text-left text-xs">
          <caption className="sr-only">Structured experiment event log</caption>
          <thead className="bg-[#171C26] text-[#94A3B8]">
            <tr className="border-b border-[#252C38]">
              <th scope="col" className="px-3 py-2.5 font-medium">Timestamp</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Severity</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Event type</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Message (plain text)</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Case ID</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Provenance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
            {filtered.map((evt) => (
              <tr key={evt.eventId} className="hover:bg-[#11151D]">
                <td className="px-3 py-2.5 font-mono text-[#94A3B8] whitespace-nowrap">
                  {evt.timestampIso}
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge
                    tone={
                      evt.severity === 'error'
                        ? 'failure'
                        : evt.severity === 'warning'
                          ? 'uncertainty'
                          : evt.severity === 'success'
                            ? 'verified'
                            : 'info'
                    }
                    label={evt.severity}
                  />
                </td>
                <td className="px-3 py-2.5 font-mono text-[#CBD5E1] whitespace-nowrap">
                  {evt.eventType}
                </td>
                <td className="px-3 py-2.5 text-[#F1F5F9] break-words max-w-md">
                  {evt.message}
                </td>
                <td className="px-3 py-2.5 font-mono text-[#CBD5E1] whitespace-nowrap">
                  {evt.caseId ?? '—'}
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge
                    tone={evt.provenance === DataProvenance.DEMO_FIXTURE ? 'uncertainty' : 'neutral'}
                    label={evt.provenance}
                    mono
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
