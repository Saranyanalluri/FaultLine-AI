import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, CircleSlash, HelpCircle, Unplug } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StatusBadge,
} from '../../../components/ui';
import { SystemCapabilityItem, SystemCapabilityStatus } from '../../../types';
import { SemanticTone } from '../../../utils';

export interface SystemReadinessPanelProps {
  capabilities: readonly SystemCapabilityItem[];
}

function getCapabilityMeta(status: SystemCapabilityStatus): {
  label: string;
  tone: SemanticTone;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'available':
      return { label: 'Available', tone: 'verified', icon: CheckCircle2 };
    case 'disconnected':
      return { label: 'Disconnected', tone: 'neutral', icon: Unplug };
    case 'unverified':
      return { label: 'Unverified', tone: 'uncertainty', icon: HelpCircle };
    case 'unavailable':
      return { label: 'Unavailable', tone: 'neutral', icon: CircleSlash };
  }
}

export function SystemReadinessPanel({ capabilities }: SystemReadinessPanelProps) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1 min-w-0">
          <CardTitle>System Readiness</CardTitle>
          <CardDescription>
            Actual known availability of runtime and backend components.
          </CardDescription>
        </div>
        <Link to="/settings" className="shrink-0">
          <Button
            variant="secondary"
            size="sm"
            trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Settings
          </Button>
        </Link>
      </CardHeader>

      <CardContent className="flex-1">
        <ul className="divide-y divide-[#252C38]" role="list">
          {capabilities.map((item) => {
            const meta = getCapabilityMeta(item.status);
            const Icon = meta.icon;
            return (
              <li key={item.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[#F1F5F9]">{item.label}</span>
                  <StatusBadge
                    tone={meta.tone}
                    label={meta.label}
                    icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  />
                </div>
                <p className="text-xs text-[#94A3B8] leading-snug">{item.detail}</p>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
