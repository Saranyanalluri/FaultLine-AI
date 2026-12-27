import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  IconButton,
  Input,
  Select,
  StatusBadge,
} from '../../../components/ui';
import { PolicyField, PolicyFieldType } from '../../../types';
import { collectReferencedFieldIds } from '../../../utils';
import { ExpressionNode } from '../../../types';

export interface FieldSchemaEditorProps {
  fields: readonly PolicyField[];
  expression: ExpressionNode;
  readOnly: boolean;
  onAddField: (field: PolicyField) => void;
  onUpdateField: (originalId: string, updated: PolicyField) => void;
  onRemoveField: (fieldId: string, removeReferences: boolean) => void;
}

export function FieldSchemaEditor({
  fields,
  expression,
  readOnly,
  onAddField,
  onUpdateField,
  onRemoveField,
}: FieldSchemaEditorProps) {
  const referencedIds = collectReferencedFieldIds(expression);
  const [newId, setNewId] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<PolicyFieldType>('decimal');
  const [newUnit, setNewUnit] = useState('');
  const [newError, setNewError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const handleCreate = () => {
    const cleanId = newId.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!cleanId) {
      setNewError('Enter a snake_case field identifier.');
      return;
    }
    if (fields.some((field) => field.id === cleanId)) {
      setNewError(`Field identifier "${cleanId}" already exists.`);
      return;
    }
    if (!newLabel.trim()) {
      setNewError('Enter a human-readable field label.');
      return;
    }

    const field: PolicyField = {
      id: cleanId,
      label: newLabel.trim(),
      description: '',
      type: newType,
      ...(newUnit.trim() ? { unit: newUnit.trim() } : {}),
      ...(newType === 'integer' || newType === 'decimal' ? { min: '0' } : {}),
      ...(newType === 'enum' ? { enumValues: ['option_a', 'option_b'] } : {}),
    };
    onAddField(field);
    setNewId('');
    setNewLabel('');
    setNewUnit('');
    setNewError(null);
  };

  const pendingField = fields.find((f) => f.id === pendingDeleteId) ?? null;
  const pendingIsReferenced = pendingDeleteId ? referencedIds.has(pendingDeleteId) : false;

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        {fields.map((field) => {
          const isReferenced = referencedIds.has(field.id);
          return (
            <div
              key={field.id}
              className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <code className="font-mono text-xs font-semibold text-[#F1F5F9]">
                    {field.id}
                  </code>
                  <StatusBadge tone="neutral" label={field.type} mono />
                  {isReferenced && (
                    <StatusBadge tone="info" label="Referenced in expression" />
                  )}
                </div>
                {!readOnly && (
                  <IconButton
                    label={`Remove field ${field.id}`}
                    variant="danger"
                    size="sm"
                    icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => setPendingDeleteId(field.id)}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Input
                  label="Label"
                  value={field.label}
                  disabled={readOnly}
                  onChange={(event) =>
                    onUpdateField(field.id, { ...field, label: event.target.value })
                  }
                />

                <Select
                  label="Field type"
                  value={field.type}
                  disabled={readOnly}
                  onChange={(event) => {
                    const nextType = event.target.value as PolicyFieldType;
                    onUpdateField(field.id, {
                      id: field.id,
                      label: field.label,
                      description: field.description,
                      type: nextType,
                      ...(field.unit ? { unit: field.unit } : {}),
                      ...(nextType === 'integer' || nextType === 'decimal'
                        ? { min: field.min ?? '0', ...(field.max ? { max: field.max } : {}) }
                        : {}),
                      ...(nextType === 'enum'
                        ? { enumValues: field.enumValues ?? ['option_a', 'option_b'] }
                        : {}),
                    });
                  }}
                  options={[
                    { value: 'boolean', label: 'Boolean' },
                    { value: 'integer', label: 'Integer' },
                    { value: 'decimal', label: 'Decimal (exact string)' },
                    { value: 'enum', label: 'Enumeration' },
                  ]}
                />

                <Input
                  label="Unit (optional)"
                  value={field.unit ?? ''}
                  disabled={readOnly}
                  placeholder="e.g. INR per year, years"
                  onChange={(event) =>
                    onUpdateField(field.id, {
                      ...field,
                      unit: event.target.value || undefined,
                    })
                  }
                />
              </div>

              {(field.type === 'integer' || field.type === 'decimal') && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="Minimum (exact string)"
                    mono
                    value={field.min ?? ''}
                    disabled={readOnly}
                    placeholder="e.g. 0"
                    onChange={(event) =>
                      onUpdateField(field.id, {
                        ...field,
                        min: event.target.value || undefined,
                      })
                    }
                  />
                  <Input
                    label="Maximum (exact string)"
                    mono
                    value={field.max ?? ''}
                    disabled={readOnly}
                    placeholder="Optional"
                    onChange={(event) =>
                      onUpdateField(field.id, {
                        ...field,
                        max: event.target.value || undefined,
                      })
                    }
                  />
                </div>
              )}

              {field.type === 'enum' && (
                <Input
                  label="Enumeration values (comma-separated)"
                  mono
                  value={(field.enumValues ?? []).join(', ')}
                  disabled={readOnly}
                  onChange={(event) =>
                    onUpdateField(field.id, {
                      ...field,
                      enumValues: event.target.value
                        .split(',')
                        .map((item) => item.trim())
                        .filter((item) => item.length > 0),
                    })
                  }
                />
              )}

              <Input
                label="Description"
                value={field.description}
                disabled={readOnly}
                onChange={(event) =>
                  onUpdateField(field.id, { ...field, description: event.target.value })
                }
              />
            </div>
          );
        })}
      </div>

      {!readOnly && (
        <div className="rounded-[6px] border border-dashed border-[#343E4F] bg-[#090B10] p-4 space-y-3">
          <h3 className="text-xs font-semibold text-[#F1F5F9]">Add field to schema</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Field identifier"
              mono
              value={newId}
              placeholder="e.g. thesis_completed"
              onChange={(event) => {
                setNewId(event.target.value);
                setNewError(null);
              }}
            />
            <Input
              label="Human-readable label"
              value={newLabel}
              placeholder="e.g. Thesis completed"
              onChange={(event) => {
                setNewLabel(event.target.value);
                setNewError(null);
              }}
            />
            <Select
              label="Type"
              value={newType}
              onChange={(event) => setNewType(event.target.value as PolicyFieldType)}
              options={[
                { value: 'boolean', label: 'Boolean' },
                { value: 'integer', label: 'Integer' },
                { value: 'decimal', label: 'Decimal' },
                { value: 'enum', label: 'Enumeration' },
              ]}
            />
            <Input
              label="Unit (optional)"
              value={newUnit}
              placeholder="Optional"
              onChange={(event) => setNewUnit(event.target.value)}
            />
          </div>
          {newError && (
            <p role="alert" className="text-xs text-[#F87171]">
              {newError}
            </p>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={handleCreate}
            leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Add field
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteId)}
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={() => {
          if (pendingDeleteId) {
            onRemoveField(pendingDeleteId, pendingIsReferenced);
          }
        }}
        title={`Remove field "${pendingField?.id ?? ''}"?`}
        description={
          pendingIsReferenced
            ? `This field is currently referenced in the logical eligibility expression. Confirming will remove the field AND delete its referencing conditions from the AST — review the remaining logical group arity carefully.`
            : `This field is not referenced by any expression condition and can be removed safely.`
        }
        confirmLabel={pendingIsReferenced ? 'Remove field & references' : 'Remove field'}
        destructive
      />
    </div>
  );
}
