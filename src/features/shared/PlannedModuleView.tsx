import { Link } from 'react-router-dom';
import { ArrowLeft, Settings } from 'lucide-react';
import {
  BackendConnectionIndicator,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CodeBlock,
  EmptyState,
  NavIcon,
  PageHeader,
  StatusBadge,
} from '../../components/ui';
import { useAppState } from '../../state';
import { DataProvenance, IconName, ModuleCapability } from '../../types';
import { PROVENANCE_META } from '../../utils';

export interface PlannedModuleViewProps {
  title: string;
  sectionLabel: string;
  description: string;
  plannedPhase: string;
  icon: IconName;
  emptyTitle: string;
  emptyDescription: string;
  capabilities: readonly ModuleCapability[];
  backendDependencies: readonly string[];
  contractPreview?: {
    title: string;
    language: string;
    code: string;
  };
}

export function PlannedModuleView({
  title,
  sectionLabel,
  description,
  plannedPhase,
  icon,
  emptyTitle,
  emptyDescription,
  capabilities,
  backendDependencies,
  contractPreview,
}: PlannedModuleViewProps) {
  const { backendStatus } = useAppState();
  const unavailableMeta = PROVENANCE_META[DataProvenance.UNAVAILABLE];

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel={sectionLabel}
        metadata={
          <>
            <span>Planned for {plannedPhase}</span>
            <span aria-hidden="true">·</span>
            <span>Not implemented in F0</span>
          </>
        }
        title={title}
        description={description}
        actions={
          <>
            <StatusBadge tone={unavailableMeta.tone} label="Data unavailable" />
            <BackendConnectionIndicator status={backendStatus} />
          </>
        }
      />

      <EmptyState
        icon={<NavIcon name={icon} className="h-5 w-5" />}
        meta={`Module scope · ${plannedPhase}`}
        title={emptyTitle}
        description={emptyDescription}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/">
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Return to Command Center
              </Button>
            </Link>
            <Link to="/settings">
              <Button
                variant="ghost"
                size="sm"
                leadingIcon={<Settings className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                System Settings
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 items-stretch">
        <Card className="lg:col-span-2 flex flex-col">
          <CardHeader>
            <CardTitle>Intended Capabilities</CardTitle>
            <CardDescription>
              Scope reserved for subsequent implementation phases. No mock outputs or simulated
              measurements are rendered here.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1">
            <ul className="divide-y divide-[#252C38]" role="list">
              {capabilities.map((cap, index) => (
                <li key={cap.id} className="py-3.5 first:pt-0 last:pb-0 flex gap-3.5">
                  <span className="font-mono text-xs text-[#8294AD] pt-0.5 tabular-nums shrink-0">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-medium text-[#F1F5F9]">{cap.title}</p>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">{cap.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>Backend Requirements</CardTitle>
            <CardDescription>
              External services required before this module produces verified results.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1 space-y-4">
            <ul className="space-y-2.5" role="list">
              {backendDependencies.map((dependency) => (
                <li
                  key={dependency}
                  className="rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2 text-xs font-mono text-[#CBD5E1]"
                >
                  {dependency}
                </li>
              ))}
            </ul>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Z3 SMT verification and local Ollama evaluations are intentionally excluded from the
              browser bundle and run only in the separate Python backend.
            </p>
          </CardContent>
        </Card>
      </div>

      {contractPreview && (
        <CodeBlock
          title={contractPreview.title}
          language={contractPreview.language}
          code={contractPreview.code}
          showLineNumbers
        />
      )}
    </div>
  );
}
