import { useState } from 'react';
import { Copy, FolderOpen, Pencil, Trash2, Upload } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  Dialog,
  Input,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../../components/ui';
import { ExperimentConfig } from '../../../types';
import { importExperimentConfigJson } from '../../../utils';

export interface LoadExperimentDialogProps {
  open: boolean;
  onClose: () => void;
  drafts: readonly ExperimentConfig[];
  storageWarning?: string;
  onLoadDraft: (draft: ExperimentConfig) => void;
  onRenameDraft: (localDraftId: string, newName: string) => void;
  onDuplicateDraft: (draft: ExperimentConfig) => void;
  onDeleteDraft: (localDraftId: string) => void;
  onImportConfig: (config: ExperimentConfig) => void;
}

export function LoadExperimentDialog({
  open,
  onClose,
  drafts,
  storageWarning,
  onLoadDraft,
  onRenameDraft,
  onDuplicateDraft,
  onDeleteDraft,
  onImportConfig,
}: LoadExperimentDialogProps) {
  const [tab, setTab] = useState('drafts');
  const [rawJson, setRawJson] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ExperimentConfig | null>(null);

  const handleValidateImport = () => {
    const res = importExperimentConfigJson(rawJson);
    if (!res.ok) {
      setImportErrors(res.errors);
      return;
    }
    setImportErrors([]);
    onImportConfig(res.config);
    setRawJson('');
    onClose();
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title="Load or Import Experiment Configuration"
        description="Manage browser-local configuration drafts or safely import a versioned JSON envelope (credentials rejected)."
        size="lg"
        footer={
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        }
      >
        <Tabs
          ariaLabel="Load or import experiment configuration"
          activeId={tab}
          onChange={setTab}
          items={[
            {
              id: 'drafts',
              label: `Local Drafts (${drafts.length})`,
              content: (
                <div className="space-y-3">
                  {storageWarning && (
                    <div className="rounded-[6px] border border-[#4D3B18] bg-[#1D180F] px-3 py-2 text-xs text-[#FDE68A]">
                      {storageWarning}
                    </div>
                  )}
                  <p className="text-xs text-[#94A3B8]">
                    Stored solely in browser-local storage. No API keys or demonstration execution
                    results are persisted.
                  </p>
                  {drafts.length === 0 ? (
                    <p className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 text-xs text-[#94A3B8]">
                      No saved local configuration drafts yet. Click Save Configuration to store
                      your current draft.
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {drafts.map((draft) => (
                        <li
                          key={draft.localDraftId}
                          className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3 space-y-2"
                        >
                          {editingId === draft.localDraftId ? (
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="flex-1 min-w-[200px]">
                                <Input
                                  label="Rename draft"
                                  value={editingName}
                                  onChange={(e) => setEditingName(e.target.value)}
                                />
                              </div>
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => {
                                  onRenameDraft(draft.localDraftId, editingName);
                                  setEditingId(null);
                                }}
                              >
                                Save name
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-medium text-sm text-[#F1F5F9] truncate">
                                  {draft.name}
                                </div>
                                <div className="font-mono text-[11px] text-[#94A3B8]">
                                  {draft.localDraftId} · {draft.modelConfig.providerId} /{' '}
                                  {draft.modelConfig.modelId}
                                </div>
                              </div>
                              <StatusBadge
                                tone={
                                  draft.provenance === 'imported_unverified'
                                    ? 'uncertainty'
                                    : 'neutral'
                                }
                                label={
                                  draft.provenance === 'imported_unverified'
                                    ? 'Imported'
                                    : 'Local draft'
                                }
                              />
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                onLoadDraft(draft);
                                onClose();
                              }}
                              leadingIcon={<FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Load
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditingId(draft.localDraftId);
                                setEditingName(draft.name);
                              }}
                              leadingIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Rename
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => onDuplicateDraft(draft)}
                              leadingIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                            >
                              Duplicate
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setPendingDelete(draft)}
                              leadingIcon={<Trash2 className="h-3.5 w-3.5 text-[#F87171]" aria-hidden="true" />}
                            >
                              Delete
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ),
            },
            {
              id: 'import',
              label: 'Import JSON',
              content: (
                <div className="space-y-3">
                  <Textarea
                    label="Paste experiment configuration JSON (max 512 KiB)"
                    mono
                    value={rawJson}
                    onChange={(e) => setRawJson(e.target.value)}
                    placeholder='{"envelopeType": "faultline_experiment_config", ...}'
                    helperText="Rejects malformed JSON, unsupported schema versions, prototype keys, and any credential/API key fields."
                  />
                  {importErrors.length > 0 && (
                    <div
                      role="alert"
                      className="rounded-[6px] border border-[#4E2328] bg-[#1E1214] p-3 text-xs text-[#FCA5A5] space-y-1"
                    >
                      <div className="font-semibold">Import rejected:</div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {importErrors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="flex justify-end">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleValidateImport}
                      leadingIcon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
                    >
                      Validate & Import Draft
                    </Button>
                  </div>
                </div>
              ),
            },
          ]}
        />
      </Dialog>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) {
            onDeleteDraft(pendingDelete.localDraftId);
          }
          setPendingDelete(null);
        }}
        title={`Delete draft "${pendingDelete?.name ?? ''}"?`}
        description="Removes this configuration draft from browser-local storage."
        confirmLabel="Delete draft"
        destructive
      />
    </>
  );
}
