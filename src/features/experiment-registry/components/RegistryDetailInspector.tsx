import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Download, Lock, Pencil, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Input,
  StatusBadge,
} from '../../../components/ui';
import type { RegistryExperimentRecord } from '../../../types';
import { PROVENANCE_META, REGISTRY_STATUS_META } from '../../../utils';

export interface RegistryDetailInspectorProps {
  record: RegistryExperimentRecord | null;
  onExport: (record: RegistryExperimentRecord) => void;
  onRenameLocalDraft: (localDraftId: string, newTitle: string) => void;
  onDeleteLocalDraft: (localDraftId: string) => void;
}

function formatMetaValue(value: string | number | null): string {
  if (value === null || value === '') return '—';
  return String(value);
}

export function RegistryDetailInspector({
  record,
  onExport,
  onRenameLocalDraft,
  onDeleteLocalDraft,
}: RegistryDetailInspectorProps) {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [titleError, setTitleError] = useState<string | undefined>(undefined);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    setEditing(false);
    setDraftTitle(record?.title ?? '');
    setTitleError(undefined);
    setConfirmDeleteOpen(false);
  }, [record?.id, record?.title]);

  if (!record) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Experiment Inspector</CardTitle>
          <CardDescription>
            Select any row in the registry table to inspect its configuration snapshot,
            reproducibility metadata, related module links, and export options.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const statusMeta = REGISTRY_STATUS_META[record.status];
  const provenanceMeta = PROVENANCE_META[record.provenance];
  const isLocalDraft = record.source === 'local_draft';

  const handleRenameSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = draftTitle.trim();
    if (!trimmed) {
      setTitleError('Enter a non-empty draft title.');
      return;
    }
    setTitleError(undefined);
    onRenameLocalDraft(record.id, trimmed);
    setEditing(false);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={statusMeta.tone} label={statusMeta.label} />
              <StatusBadge tone={provenanceMeta.tone} label={provenanceMeta.label} />
              {!isLocalDraft && (
                <span className="inline-flex items-center gap-1 text-xs text-[#94A3B8]">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Immutable record
                </span>
              )}
            </div>
            <CardTitle className="break-words">{record.title}</CardTitle>
            <CardDescription className="font-mono text-xs break-all">{record.id}</CardDescription>
          </div>

          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => onExport(record)}
          >
            Export JSON
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <p className="text-sm text-[#CBD5E1] leading-relaxed">{record.description}</p>

        {isLocalDraft && editing && (
          <form
            onSubmit={handleRenameSubmit}
            className="space-y-3 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4"
          >
            <Input
              label="Rename local draft"
              value={draftTitle}
              onChange={(event) => {
                setDraftTitle(event.target.value);
                if (titleError) setTitleError(undefined);
              }}
              error={titleError}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" variant="primary">
                Save title
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setDraftTitle(record.title);
                  setTitleError(undefined);
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Configuration Snapshot
            </h3>
            <dl className="grid grid-cols-1 gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-[#94A3B8]">Policy</dt>
                <dd className="mt-0.5 text-[#F1F5F9] font-medium">
                  {record.configSnapshot.policyTitle}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Policy version</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.policyVersion)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Provider adapter</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.providerId)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Model ID</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.modelId)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Strategy</dt>
                <dd className="mt-0.5 text-[#CBD5E1]">{record.configSnapshot.strategyLabel}</dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Temperature / Max tokens</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.temperature)} /{' '}
                  {formatMetaValue(record.configSnapshot.maxOutputTokens)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Requested cases</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.requestedCaseCount)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Max target calls</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.maxTargetModelCalls)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Retries / Concurrency</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.maxRetries)} /{' '}
                  {formatMetaValue(record.configSnapshot.maxConcurrency)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Solver timeout (ms)</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.configSnapshot.solverTimeoutMs)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Reproducibility Metadata
            </h3>
            <dl className="grid grid-cols-1 gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-[#94A3B8]">Generation seed</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.reproducibility.seed)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Held-out seed</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.reproducibility.heldOutSeed)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Policy schema</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.reproducibility.policySchemaVersion)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Z3 solver version</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.reproducibility.solverVersion)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Backend commit SHA</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.reproducibility.backendCommitSha)}
                </dd>
              </div>
              <div>
                <dt className="text-[#94A3B8]">Created</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.reproducibility.createdAtIso)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[#94A3B8]">Last updated</dt>
                <dd className="mt-0.5 font-mono text-[#CBD5E1]">
                  {formatMetaValue(record.reproducibility.updatedAtIso)}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {record.tags.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">Tags</h3>
            <div className="flex flex-wrap gap-2">
              {record.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-[4px] border border-[#252C38] bg-[#171C26] px-2 py-0.5 font-mono text-[11px] text-[#CBD5E1]"
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
        )}

        {record.notes.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">Audit Notes</h3>
            <ul className="space-y-1.5 rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 text-xs text-[#CBD5E1] list-disc list-inside leading-relaxed">
              {record.notes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        )}

        {record.relatedLinks.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Associated Research Modules
            </h3>
            <div className="flex flex-wrap gap-2">
              {record.relatedLinks.map((link) => (
                <Link
                  key={`${link.path}:${link.label}`}
                  to={link.path}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#252C38] bg-[#171C26] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-[#8B5CF6] hover:text-[#C4B5FD] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B5CF6]"
                >
                  <span>{link.label}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        )}
      </CardContent>

      <CardFooter>
        {isLocalDraft ? (
          <>
            <span className="text-xs text-[#94A3B8]">
              Local draft stored only in your browser.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  setDraftTitle(record.title);
                  setEditing(true);
                }}
              >
                Rename draft
              </Button>
              <Button
                size="sm"
                variant="danger"
                leadingIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                Delete draft
              </Button>
            </div>
          </>
        ) : (
          <span className="text-xs text-[#94A3B8]">
            {record.source === 'demo_fixture'
              ? 'Synthetic demonstration fixture — read-only.'
              : 'Backend-recorded experiment — read-only.'}
          </span>
        )}
      </CardFooter>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          onDeleteLocalDraft(record.id);
          setConfirmDeleteOpen(false);
        }}
        title="Delete local experiment draft?"
        description={`Remove "${record.title}" from browser local storage. This cannot be undone.`}
        confirmLabel="Delete draft"
        destructive
      />
    </Card>
  );
}
