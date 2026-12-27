import { useMemo, useState } from 'react';
import { Download, Plus, Save, Upload } from 'lucide-react';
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
  BASIC_SCHOLARSHIP_REFERENCE_CASES,
  BUNDLED_POLICY_TEMPLATES,
  cloneApplicantCase,
  clonePolicyDocument,
  createEmptyCaseForPolicy,
  SCHOLARSHIP_BASIC_TEMPLATE,
} from '../../fixtures';
import { useAppState } from '../../state';
import {
  ApplicantCase,
  ExpressionNode,
  POLICY_SCHEMA_VERSION,
  PolicyDocument,
  PolicyField,
} from '../../types';
import {
  createStableNodeId,
  deleteLocalDraft,
  loadLocalPolicyDrafts,
  removeFieldReferencesFromAst,
  saveLocalPolicyDrafts,
  serializePolicyExport,
  upsertLocalDraft,
  validateApplicantCase,
  validatePolicyStructure,
} from '../../utils';
import { ApplicantFactEditor } from './components/ApplicantFactEditor';
import { ExpressionBuilder } from './components/ExpressionBuilder';
import { FieldSchemaEditor } from './components/FieldSchemaEditor';
import { ImportPolicyDialog } from './components/ImportPolicyDialog';
import { NaturalLanguagePreview } from './components/NaturalLanguagePreview';
import { PolicyInspectorPanel } from './components/PolicyInspectorPanel';
import { PolicyLibraryPanel } from './components/PolicyLibraryPanel';
import { PolicyMetadataEditor } from './components/PolicyMetadataEditor';

function createBlankPolicy(): PolicyDocument {
  const idSuffix = Date.now().toString(36).slice(-4);
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    policyId: `custom-policy-${idSuffix}`,
    policyVersion: '0.1.0',
    title: 'Untitled Synthetic Policy',
    description: 'Browser-local policy draft for synthetic research evaluation.',
    domain: 'scholarship_eligibility',
    provenance: 'local_draft',
    sourceLabel: 'User-created browser-local draft — synthetic research data only.',
    isImmutableTemplate: false,
    updatedAtIso: new Date().toISOString(),
    fields: [
      {
        id: 'criterion_a',
        label: 'Criterion A',
        description: 'Example decimal criterion.',
        type: 'decimal',
        min: '0',
      },
      {
        id: 'criterion_b',
        label: 'Criterion B',
        description: 'Example Boolean flag.',
        type: 'boolean',
      },
    ],
    expression: {
      id: createStableNodeId('grp'),
      kind: 'group',
      operator: 'AND',
      children: [
        {
          id: createStableNodeId('cond'),
          kind: 'comparison',
          fieldId: 'criterion_a',
          operator: 'gte',
          value: { kind: 'decimal', raw: '1.0' },
        },
        {
          id: createStableNodeId('pred'),
          kind: 'boolean_predicate',
          fieldId: 'criterion_b',
          expected: true,
        },
      ],
    },
  };
}

export function PolicyStudioPage() {
  const { backendStatus } = useAppState();
  const { pushToast } = useToast();

  const [initialDraftLoad] = useState(() => loadLocalPolicyDrafts());
  const [drafts, setDrafts] = useState<PolicyDocument[]>(initialDraftLoad.drafts);
  const [storageWarning, setStorageWarning] = useState<string | undefined>(
    initialDraftLoad.warning,
  );

  const [activePolicy, setActivePolicy] = useState<PolicyDocument>(() =>
    clonePolicyDocument(SCHOLARSHIP_BASIC_TEMPLATE),
  );
  const [applicantCase, setApplicantCase] = useState<ApplicantCase>(() =>
    cloneApplicantCase(BASIC_SCHOLARSHIP_REFERENCE_CASES[0]!),
  );
  const [editorTab, setEditorTab] = useState('builder');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    SCHOLARSHIP_BASIC_TEMPLATE.expression.id,
  );
  const [importOpen, setImportOpen] = useState(false);
  const [pendingDeleteDraft, setPendingDeleteDraft] = useState<PolicyDocument | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  const isReadOnlyTemplate = Boolean(activePolicy.isImmutableTemplate);

  const policyValidation = useMemo(
    () => validatePolicyStructure(activePolicy),
    [activePolicy],
  );
  const caseValidation = useMemo(
    () => validateApplicantCase(activePolicy, applicantCase),
    [activePolicy, applicantCase],
  );

  const referenceCases = useMemo(
    () =>
      activePolicy.policyId === SCHOLARSHIP_BASIC_TEMPLATE.policyId
        ? BASIC_SCHOLARSHIP_REFERENCE_CASES
        : [],
    [activePolicy.policyId],
  );

  const invalidateCaseExpectationOnPolicyEdit = (reason: string) => {
    setApplicantCase((prev) => {
      if (!prev.referenceExpectation?.applicable) {
        return prev;
      }
      return {
        ...prev,
        referenceExpectation: {
          ...prev.referenceExpectation,
          applicable: false,
          invalidatedReason: reason,
        },
      };
    });
  };

  const persistDraftList = (nextDrafts: PolicyDocument[]) => {
    setDrafts(nextDrafts);
    const saved = saveLocalPolicyDrafts(nextDrafts);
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

  const handleSelectPolicy = (policy: PolicyDocument) => {
    const cloned = clonePolicyDocument(policy);
    setActivePolicy(cloned);
    setSelectedNodeId(cloned.expression.id);
    setIsDirty(false);
    if (cloned.policyId === SCHOLARSHIP_BASIC_TEMPLATE.policyId) {
      setApplicantCase(cloneApplicantCase(BASIC_SCHOLARSHIP_REFERENCE_CASES[0]!));
    } else {
      setApplicantCase(createEmptyCaseForPolicy(cloned));
    }
  };

  const handleNewPolicy = () => {
    const fresh = createBlankPolicy();
    setActivePolicy(fresh);
    setApplicantCase(createEmptyCaseForPolicy(fresh));
    setSelectedNodeId(fresh.expression.id);
    setIsDirty(true);
    setEditorTab('builder');
    pushToast({
      title: 'Created new local draft',
      description: 'Click Save Draft to store it in browser-local storage.',
      tone: 'info',
    });
  };

  const handleDuplicate = (policy: PolicyDocument) => {
    const suffix = Date.now().toString(36).slice(-4);
    const copy: PolicyDocument = {
      ...clonePolicyDocument(policy),
      policyId: `${policy.policyId}-copy-${suffix}`.slice(0, 62),
      title: `${policy.title} (Copy)`,
      provenance: 'local_draft',
      sourceLabel: `Local draft duplicated from ${policy.policyId} — synthetic research data only.`,
      isImmutableTemplate: false,
      updatedAtIso: new Date().toISOString(),
    };
    const nextDrafts = upsertLocalDraft(drafts, copy);
    persistDraftList(nextDrafts);
    setActivePolicy(copy);
    setApplicantCase(createEmptyCaseForPolicy(copy));
    setSelectedNodeId(copy.expression.id);
    setIsDirty(false);
    pushToast({
      title: 'Draft duplicated',
      description: `Saved "${copy.title}" to browser-local storage.`,
      tone: 'verified',
    });
  };

  const handleSaveDraft = () => {
    if (isReadOnlyTemplate) {
      handleDuplicate(activePolicy);
      return;
    }
    const nextPolicy: PolicyDocument = {
      ...activePolicy,
      isImmutableTemplate: false,
      provenance:
        activePolicy.provenance === 'imported_unverified' ? 'imported_unverified' : 'local_draft',
      updatedAtIso: new Date().toISOString(),
    };
    const nextDrafts = upsertLocalDraft(drafts, nextPolicy);
    persistDraftList(nextDrafts);
    setActivePolicy(nextPolicy);
    setIsDirty(false);
    pushToast({
      title: 'Draft saved locally',
      description: 'Stored in browser-local storage only (not persisted to a backend).',
      tone: 'verified',
    });
  };

  const handleConfirmDeleteDraft = () => {
    if (!pendingDeleteDraft) {
      return;
    }
    const nextDrafts = deleteLocalDraft(drafts, pendingDeleteDraft.policyId);
    persistDraftList(nextDrafts);
    if (activePolicy.policyId === pendingDeleteDraft.policyId) {
      handleSelectPolicy(SCHOLARSHIP_BASIC_TEMPLATE);
    }
    pushToast({
      title: 'Local draft deleted',
      description: `Removed "${pendingDeleteDraft.title}" from browser storage.`,
      tone: 'neutral',
    });
    setPendingDeleteDraft(null);
  };

  const handleExportPolicy = () => {
    const json = serializePolicyExport(activePolicy);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activePolicy.policyId}.policy.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast({
      title: 'Policy exported',
      description: `${activePolicy.policyId}.policy.json downloaded.`,
      tone: 'verified',
    });
  };

  const handleUpdateExpression = (nextExpression: ExpressionNode) => {
    setActivePolicy((prev) => ({ ...prev, expression: nextExpression }));
    setIsDirty(true);
    invalidateCaseExpectationOnPolicyEdit(
      'Eligibility expression was edited; handcrafted reference expectation no longer applies.',
    );
  };

  const handleAddField = (field: PolicyField) => {
    setActivePolicy((prev) => ({ ...prev, fields: [...prev.fields, field] }));
    setIsDirty(true);
    invalidateCaseExpectationOnPolicyEdit('Policy field schema changed.');
  };

  const handleUpdateField = (originalId: string, updated: PolicyField) => {
    setActivePolicy((prev) => ({
      ...prev,
      fields: prev.fields.map((field) => (field.id === originalId ? updated : field)),
    }));
    setIsDirty(true);
    invalidateCaseExpectationOnPolicyEdit('Policy field schema changed.');
  };

  const handleRemoveField = (fieldId: string, removeReferences: boolean) => {
    setActivePolicy((prev) => {
      const nextFields = prev.fields.filter((field) => field.id !== fieldId);
      let nextExpr = prev.expression;
      if (removeReferences) {
        const cleaned = removeFieldReferencesFromAst(prev.expression, fieldId);
        if (cleaned) {
          nextExpr = cleaned;
        }
      }
      return { ...prev, fields: nextFields, expression: nextExpr };
    });
    setIsDirty(true);
    invalidateCaseExpectationOnPolicyEdit(`Field "${fieldId}" was removed from the policy.`);
  };

  const editorTabs = [
    {
      id: 'builder',
      label: 'Expression Builder',
      content: (
        <div className="space-y-4">
          {isReadOnlyTemplate && (
            <div className="rounded-[6px] border border-[#1E3A5F] bg-[#101A27] px-3.5 py-2.5 text-xs text-[#BFDBFE] flex flex-wrap items-center justify-between gap-2">
              <span>
                Immutable bundled template. Duplicate to edit fields or logical conditions as a
                browser-local draft.
              </span>
              <Button variant="secondary" size="sm" onClick={() => handleDuplicate(activePolicy)}>
                Duplicate to edit
              </Button>
            </div>
          )}
          <ExpressionBuilder
            expression={activePolicy.expression}
            fields={activePolicy.fields}
            readOnly={isReadOnlyTemplate}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            onChange={handleUpdateExpression}
          />
        </div>
      ),
    },
    {
      id: 'fields',
      label: `Field Schema (${activePolicy.fields.length})`,
      content: (
        <FieldSchemaEditor
          fields={activePolicy.fields}
          expression={activePolicy.expression}
          readOnly={isReadOnlyTemplate}
          onAddField={handleAddField}
          onUpdateField={handleUpdateField}
          onRemoveField={handleRemoveField}
        />
      ),
    },
    {
      id: 'facts',
      label: 'Applicant Facts',
      content: (
        <ApplicantFactEditor
          policy={activePolicy}
          applicantCase={applicantCase}
          referenceCases={referenceCases}
          onLoadReferenceCase={(refCase) => setApplicantCase(cloneApplicantCase(refCase))}
          onChangeCase={setApplicantCase}
        />
      ),
    },
    {
      id: 'preview',
      label: 'Natural Language',
      content: (
        <NaturalLanguagePreview policy={activePolicy} applicantCase={applicantCase} />
      ),
    },
    {
      id: 'metadata',
      label: 'Metadata',
      content: (
        <PolicyMetadataEditor
          policy={activePolicy}
          readOnly={isReadOnlyTemplate}
          onChange={(patch) => {
            setActivePolicy((prev) => ({ ...prev, ...patch }));
            setIsDirty(true);
          }}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="FORMAL POLICY ENGINE"
        metadata={
          <>
            <StatusBadge
              tone={
                activePolicy.provenance === 'synthetic_template'
                  ? 'info'
                  : activePolicy.provenance === 'imported_unverified'
                    ? 'uncertainty'
                    : 'neutral'
              }
              label={
                activePolicy.provenance === 'synthetic_template'
                  ? 'Synthetic template'
                  : activePolicy.provenance === 'imported_unverified'
                    ? 'Imported (unverified)'
                    : 'Browser-local draft'
              }
            />
            <span aria-hidden="true">·</span>
            <span>Use synthetic research data only</span>
          </>
        }
        title="Policy Studio"
        description="Define, inspect and validate the rules behind AI decisions."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleNewPolicy}
              leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              New Policy
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setImportOpen(true)}
              leadingIcon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Import Policy
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportPolicy}
              leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Export Policy
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleSaveDraft}
              leadingIcon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {isReadOnlyTemplate ? 'Save as Local Draft' : 'Save Draft'}
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[260px_minmax(0,1fr)_390px] items-start">
        <PolicyLibraryPanel
          templates={BUNDLED_POLICY_TEMPLATES}
          drafts={drafts}
          activePolicyId={activePolicy.policyId}
          onSelect={handleSelectPolicy}
          onDuplicate={handleDuplicate}
          onDeleteDraft={(draft) => setPendingDeleteDraft(draft)}
          onResetToTemplate={handleSelectPolicy}
          storageWarning={storageWarning}
        />

        <Card className="min-w-0">
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="truncate">{activePolicy.title}</CardTitle>
                <span className="font-mono text-xs text-[#94A3B8]">
                  v{activePolicy.policyVersion}
                </span>
                {isDirty && !isReadOnlyTemplate && (
                  <StatusBadge tone="uncertainty" label="Unsaved local changes" />
                )}
              </div>
              <CardDescription>{activePolicy.sourceLabel}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Tabs
              ariaLabel="Policy studio editor sections"
              items={editorTabs}
              activeId={editorTab}
              onChange={setEditorTab}
            />
          </CardContent>
        </Card>

        <PolicyInspectorPanel
          policy={activePolicy}
          applicantCase={applicantCase}
          policyValidation={policyValidation}
          caseValidation={caseValidation}
          backendStatus={backendStatus}
          selectedNodeId={selectedNodeId}
          onSelectNode={(nodeId) => {
            setSelectedNodeId(nodeId);
            setEditorTab('builder');
          }}
        />
      </div>

      <ImportPolicyDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        hasUnsavedOrActiveDraft={!isReadOnlyTemplate}
        onConfirmImport={(imported) => {
          const nextDrafts = upsertLocalDraft(drafts, imported);
          persistDraftList(nextDrafts);
          setActivePolicy(imported);
          setApplicantCase(createEmptyCaseForPolicy(imported));
          setSelectedNodeId(imported.expression.id);
          setIsDirty(false);
          pushToast({
            title: 'Policy imported as local draft',
            description: 'Structure valid — formal verification not performed.',
            tone: 'uncertainty',
          });
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteDraft)}
        onCancel={() => setPendingDeleteDraft(null)}
        onConfirm={handleConfirmDeleteDraft}
        title={`Delete draft "${pendingDeleteDraft?.title ?? ''}"?`}
        description="This permanently removes the draft from your browser's local storage. Bundled templates are unaffected."
        confirmLabel="Delete draft"
        destructive
      />
    </div>
  );
}
