import { ArrowDown, ArrowUp, Copy, FolderPlus, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Button, IconButton } from '../../../components/ui';
import {
  ComparisonOperator,
  ExpressionNode,
  LogicalGroupOperator,
  PolicyField,
  PolicyLiteral,
} from '../../../types';
import {
  addChildToGroup,
  cn,
  COMPARISON_OPERATOR_LABELS,
  createConditionForField,
  createDefaultLiteral,
  createGroupNode,
  createStableNodeId,
  duplicateChildInGroup,
  getCompatibleOperators,
  moveChildInGroup,
  removeNodeById,
  updateNodeById,
} from '../../../utils';

export interface ExpressionBuilderProps {
  expression: ExpressionNode;
  fields: readonly PolicyField[];
  readOnly: boolean;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onChange: (next: ExpressionNode) => void;
}

interface NodeEditorProps {
  node: ExpressionNode;
  parentGroupId: string | null;
  childIndex: number;
  siblingCount: number;
  fields: readonly PolicyField[];
  readOnly: boolean;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  root: ExpressionNode;
  onChange: (next: ExpressionNode) => void;
  depth: number;
}

function NodeEditor({
  node,
  parentGroupId,
  childIndex,
  siblingCount,
  fields,
  readOnly,
  selectedNodeId,
  onSelectNode,
  root,
  onChange,
  depth,
}: NodeEditorProps) {
  const isSelected = node.id === selectedNodeId;
  const fieldMap = new Map(fields.map((field) => [field.id, field]));
  const firstField = fields[0];

  const handleWrapInNot = () => {
    onChange(
      updateNodeById(root, node.id, (target) => ({
        id: createStableNodeId('not'),
        kind: 'not',
        child: target,
      })),
    );
  };

  const renderSiblingControls = () => {
    if (readOnly || !parentGroupId) {
      return null;
    }
    return (
      <div className="flex items-center gap-0.5 shrink-0">
        <IconButton
          label="Move condition up"
          size="sm"
          className="h-7 w-7"
          disabled={childIndex === 0}
          icon={<ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => onChange(moveChildInGroup(root, parentGroupId, node.id, 'up'))}
        />
        <IconButton
          label="Move condition down"
          size="sm"
          className="h-7 w-7"
          disabled={childIndex >= siblingCount - 1}
          icon={<ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => onChange(moveChildInGroup(root, parentGroupId, node.id, 'down'))}
        />
        <IconButton
          label="Duplicate node"
          size="sm"
          className="h-7 w-7"
          icon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => onChange(duplicateChildInGroup(root, parentGroupId, node.id))}
        />
        <IconButton
          label="Remove node"
          variant="danger"
          size="sm"
          className="h-7 w-7"
          icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => onChange(removeNodeById(root, node.id))}
        />
      </div>
    );
  };

  if (node.kind === 'group') {
    return (
      <div
        id={`ast-node-${node.id}`}
        onClick={(event) => {
          event.stopPropagation();
          onSelectNode(node.id);
        }}
        className={cn(
          'rounded-[6px] border p-3.5 space-y-3 transition-colors',
          isSelected
            ? 'border-[#8B5CF6] bg-[#171C26]'
            : 'border-[#252C38] bg-[#090B10]',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`op-${node.id}`} className="sr-only">
              Logical group operator
            </label>
            <select
              id={`op-${node.id}`}
              value={node.operator}
              disabled={readOnly}
              onChange={(event) => {
                const nextOp = event.target.value as LogicalGroupOperator;
                onChange(
                  updateNodeById(root, node.id, (target) =>
                    target.kind === 'group' ? { ...target, operator: nextOp } : target,
                  ),
                );
              }}
              className="h-7 rounded-[4px] border border-[#343E4F] bg-[#11151D] px-2 font-mono text-xs font-semibold text-[#60A5FA] focus:border-[#8B5CF6]"
            >
              <option value="AND">AND</option>
              <option value="OR">OR</option>
            </select>
            <span className="font-mono text-[10px] text-[#8294AD]">{node.id}</span>
            {node.children.length < 2 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#F87171]">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Requires ≥ 2 children
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {!readOnly && firstField && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() =>
                    onChange(addChildToGroup(root, node.id, createConditionForField(firstField)))
                  }
                  leadingIcon={<Plus className="h-3 w-3" aria-hidden="true" />}
                >
                  Condition
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    const nested = createGroupNode(
                      node.operator === 'AND' ? 'OR' : 'AND',
                      [
                        createConditionForField(firstField),
                        createConditionForField(fields[1] ?? firstField),
                      ],
                    );
                    onChange(addChildToGroup(root, node.id, nested));
                  }}
                  leadingIcon={<FolderPlus className="h-3 w-3" aria-hidden="true" />}
                >
                  Group
                </Button>
                {depth > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={handleWrapInNot}
                  >
                    Wrap NOT
                  </Button>
                )}
              </>
            )}
            {renderSiblingControls()}
          </div>
        </div>

        <div className="space-y-2 pl-2 border-l border-[#252C38]">
          {node.children.length === 0 ? (
            <p className="py-2 text-xs text-[#F87171]">
              Empty group. Add at least two child conditions or groups.
            </p>
          ) : (
            node.children.map((child, idx) => (
              <NodeEditor
                key={child.id}
                node={child}
                parentGroupId={node.id}
                childIndex={idx}
                siblingCount={node.children.length}
                fields={fields}
                readOnly={readOnly}
                selectedNodeId={selectedNodeId}
                onSelectNode={onSelectNode}
                root={root}
                onChange={onChange}
                depth={depth + 1}
              />
            ))
          )}
        </div>
      </div>
    );
  }

  if (node.kind === 'not') {
    return (
      <div
        id={`ast-node-${node.id}`}
        onClick={(event) => {
          event.stopPropagation();
          onSelectNode(node.id);
        }}
        className={cn(
          'rounded-[6px] border p-3.5 space-y-2.5 transition-colors',
          isSelected
            ? 'border-[#8B5CF6] bg-[#1E1214]'
            : 'border-[#4E2328] bg-[#1E1214]/40',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#F87171]">NOT</span>
            <span className="font-mono text-[10px] text-[#94A3B8]">(exactly 1 child) · {node.id}</span>
          </div>
          <div className="flex items-center gap-1">
            {!readOnly && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => onChange(updateNodeById(root, node.id, () => node.child))}
              >
                Unwrap NOT
              </Button>
            )}
            {renderSiblingControls()}
          </div>
        </div>
        <div className="pl-2 border-l border-[#4E2328]">
          <NodeEditor
            node={node.child}
            parentGroupId={null}
            childIndex={0}
            siblingCount={1}
            fields={fields}
            readOnly={readOnly}
            selectedNodeId={selectedNodeId}
            onSelectNode={onSelectNode}
            root={root}
            onChange={onChange}
            depth={depth + 1}
          />
        </div>
      </div>
    );
  }

  const activeField = fieldMap.get(node.fieldId);

  const handleFieldChange = (nextFieldId: string) => {
    const nextField = fieldMap.get(nextFieldId);
    if (!nextField) {
      return;
    }
    onChange(updateNodeById(root, node.id, () => createConditionForField(nextField, node.id)));
  };

  return (
    <div
      id={`ast-node-${node.id}`}
      onClick={(event) => {
        event.stopPropagation();
        onSelectNode(node.id);
      }}
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-[6px] border p-2.5 transition-colors',
        isSelected
          ? 'border-[#8B5CF6] bg-[#181428]'
          : 'border-[#252C38] bg-[#11151D]',
      )}
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
        <label htmlFor={`field-${node.id}`} className="sr-only">
          Field for condition {node.id}
        </label>
        <select
          id={`field-${node.id}`}
          value={node.fieldId}
          disabled={readOnly}
          onChange={(event) => handleFieldChange(event.target.value)}
          className="h-8 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
        >
          {fields.map((field) => (
            <option key={field.id} value={field.id}>
              {field.label} ({field.type})
            </option>
          ))}
          {!activeField && (
            <option value={node.fieldId}>[Unknown: {node.fieldId}]</option>
          )}
        </select>

        {node.kind === 'boolean_predicate' ? (
          <>
            <span className="font-mono text-xs text-[#94A3B8]">must be</span>
            <label htmlFor={`bool-${node.id}`} className="sr-only">
              Expected Boolean value
            </label>
            <select
              id={`bool-${node.id}`}
              value={node.expected ? 'true' : 'false'}
              disabled={readOnly}
              onChange={(event) => {
                const expected = event.target.value === 'true';
                onChange(
                  updateNodeById(root, node.id, (target) =>
                    target.kind === 'boolean_predicate' ? { ...target, expected } : target,
                  ),
                );
              }}
              className="h-8 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 font-mono text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          </>
        ) : (
          <>
            <label htmlFor={`cmp-${node.id}`} className="sr-only">
              Comparison operator
            </label>
            <select
              id={`cmp-${node.id}`}
              value={node.operator}
              disabled={readOnly}
              onChange={(event) => {
                const operator = event.target.value as ComparisonOperator;
                onChange(
                  updateNodeById(root, node.id, (target) =>
                    target.kind === 'comparison' ? { ...target, operator } : target,
                  ),
                );
              }}
              className="h-8 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 font-mono text-xs text-[#CBD5E1] focus:border-[#8B5CF6]"
            >
              {getCompatibleOperators(activeField?.type ?? 'decimal').map((op) => (
                <option key={op} value={op}>
                  {COMPARISON_OPERATOR_LABELS[op]}
                </option>
              ))}
            </select>

            {activeField?.type === 'enum' ? (
              <select
                aria-label="Enumeration comparison value"
                value={node.value.kind === 'enum' ? node.value.value : ''}
                disabled={readOnly}
                onChange={(event) => {
                  const literal: PolicyLiteral = { kind: 'enum', value: event.target.value };
                  onChange(
                    updateNodeById(root, node.id, (target) =>
                      target.kind === 'comparison' ? { ...target, value: literal } : target,
                    ),
                  );
                }}
                className="h-8 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 font-mono text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
              >
                {(activeField.enumValues ?? []).map((val) => (
                  <option key={val} value={val}>
                    {val}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                inputMode={activeField?.type === 'integer' ? 'numeric' : 'decimal'}
                aria-label="Exact comparison value"
                value={
                  node.value.kind === 'integer' || node.value.kind === 'decimal'
                    ? node.value.raw
                    : ''
                }
                disabled={readOnly}
                onChange={(event) => {
                  const raw = event.target.value;
                  const kind = activeField?.type === 'integer' ? 'integer' : 'decimal';
                  const fallback = activeField ? createDefaultLiteral(activeField) : { kind, raw };
                  const literal: PolicyLiteral =
                    fallback.kind === 'integer' || fallback.kind === 'decimal'
                      ? { kind: fallback.kind, raw }
                      : { kind: 'decimal', raw };
                  onChange(
                    updateNodeById(root, node.id, (target) =>
                      target.kind === 'comparison' ? { ...target, value: literal } : target,
                    ),
                  );
                }}
                placeholder={activeField?.type === 'integer' ? 'e.g. 500000' : 'e.g. 8.0'}
                className="h-8 w-28 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 font-mono text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
              />
            )}
            {activeField?.unit && (
              <span className="text-[11px] font-mono text-[#94A3B8]">{activeField.unit}</span>
            )}
          </>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {!readOnly && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={handleWrapInNot}
          >
            NOT
          </Button>
        )}
        {renderSiblingControls()}
      </div>
    </div>
  );
}

export function ExpressionBuilder({
  expression,
  fields,
  readOnly,
  selectedNodeId,
  onSelectNode,
  onChange,
}: ExpressionBuilderProps) {
  return (
    <div className="space-y-3">
      <NodeEditor
        node={expression}
        parentGroupId={null}
        childIndex={0}
        siblingCount={1}
        fields={fields}
        readOnly={readOnly}
        selectedNodeId={selectedNodeId}
        onSelectNode={onSelectNode}
        root={expression}
        onChange={onChange}
        depth={0}
      />
    </div>
  );
}
