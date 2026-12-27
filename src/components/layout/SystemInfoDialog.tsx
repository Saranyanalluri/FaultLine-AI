import { useAppState } from '../../state';
import {
  BACKEND_STATUS_LABEL,
  FORMAL_VERDICT_META,
  NON_VERDICT_OUTCOME_META,
  WORKSPACE_MODE_LABEL,
} from '../../utils';
import { Button, Dialog, StatusBadge } from '../ui';

export interface SystemInfoDialogProps {
  open: boolean;
  onClose: () => void;
}

export function SystemInfoDialog({ open, onClose }: SystemInfoDialogProps) {
  const { backendStatus, workspaceMode, preferences } = useAppState();
  const formalVerdicts = Object.values(FORMAL_VERDICT_META);
  const nonVerdicts = Object.values(NON_VERDICT_OUTCOME_META);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="System Information"
      description="Current frontend foundation scope, connectivity state, and formal verdict taxonomy."
      size="lg"
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-6 text-sm">
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] p-3.5">
            <dt className="text-xs text-[#94A3B8]">Workspace mode</dt>
            <dd className="mt-1 font-medium text-[#F1F5F9]">
              {WORKSPACE_MODE_LABEL[workspaceMode]}
            </dd>
          </div>
          <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] p-3.5">
            <dt className="text-xs text-[#94A3B8]">Backend status</dt>
            <dd className="mt-1 font-medium text-[#F1F5F9]">
              {BACKEND_STATUS_LABEL[backendStatus]}
            </dd>
          </div>
          <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] p-3.5">
            <dt className="text-xs text-[#94A3B8]">Implementation phase</dt>
            <dd className="mt-1 font-mono text-xs text-[#F1F5F9]">
              F12 — Frontend Handover and Backend Preparation (F0–F11 intact)
            </dd>
          </div>
          <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] p-3.5">
            <dt className="text-xs text-[#94A3B8]">Configured backend URL draft</dt>
            <dd className="mt-1 font-mono text-xs text-[#CBD5E1] break-all">
              {preferences.apiBaseUrlDraft.trim() || 'Not configured'}
            </dd>
          </div>
        </dl>

        <div className="space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
            Formal verdicts (Z3 entailment outcomes)
          </h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {formalVerdicts.map((item) => (
              <div
                key={item.code}
                className="space-y-1.5 rounded-[6px] border border-[#252C38] bg-[#090B10] p-3"
              >
                <StatusBadge tone={item.tone} label={item.code} mono />
                <p className="text-xs text-[#94A3B8] leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
            Separate non-verdict execution states
          </h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {nonVerdicts.map((item) => (
              <div
                key={item.code}
                className="space-y-1.5 rounded-[6px] border border-[#252C38] bg-[#090B10] p-3"
              >
                <StatusBadge tone={item.tone} label={item.code} mono />
                <p className="text-xs text-[#94A3B8] leading-relaxed">{item.description}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs text-[#94A3B8] leading-relaxed">
          Z3 SMT verification and Ollama language model evaluation run in a separate Python /
          FastAPI backend service. No solver proofs or model evaluations have executed inside this
          frontend preview.
        </p>
      </div>
    </Dialog>
  );
}
