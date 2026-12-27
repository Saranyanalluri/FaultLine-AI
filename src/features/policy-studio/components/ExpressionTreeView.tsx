import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ExpressionNode, PolicyField } from '../../../types';
import {
  cn,
  COMPARISON_OPERATOR_SYMBOLS,
  formatExactValueWithUnit,
} from '../../../utils';

export interface ExpressionTreeViewProps {
  expression: ExpressionNode;
  fields: readonly PolicyField[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

interface TreeNodeProps {
  node: ExpressionNode;
  fieldMap: Map<string, PolicyField>;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  depth: number;
  isLast: boolean;
}

function TreeNode({
  node,
  fieldMap,
  selectedNodeId,
  onSelectNode,
  depth,
  isLast,
}: TreeNodeProps) {
  const [expanded, setExpanded] = useState(true);
  const isSelected = node.id === selectedNodeId;
  const connector = depth === 0 ? '' : isLast ? '└── ' : '├── ';

  if (node.kind === 'group') {
    return (
      <li role="treeitem" aria-expanded={expanded} className="space-y-1">
        <div className="flex items-center gap-1">
          {depth > 0 && (
            <span className="font-mono text-xs text-[#475569] select-none shrink-0" aria-hidden="true">
              {connector}
            </span>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${node.operator} group`}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171C26] cursor-pointer shrink-0"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectNode(node.id)}
            aria-pressed={isSelected}
            className={cn(
              'inline-flex items-center gap-2 rounded-[4px] border px-2 py-0.5 font-mono text-xs font-semibold transition-colors cursor-pointer',
              isSelected
                ? 'border-[#8B5CF6] bg-[#181428] text-[#F1F5F9]'
                : node.operator === 'AND'
                  ? 'border-[#1E3A5F] bg-[#101A27] text-[#60A5FA] hover:border-[#60A5FA]'
                  : 'border-[#43306E] bg-[#181428] text-[#C4B5FD] hover:border-[#8B5CF6]',
            )}
          >
            <span>{node.operator}</span>
            <span className="text-[10px] font-normal text-[#94A3B8] tabular-nums">
              ({node.children.length})
            </span>
          </button>
        </div>

        {expanded && node.children.length > 0 && (
          <ul role="group" className="ml-5 space-y-1 border-l border-[#252C38] pl-2.5">
            {node.children.map((child, idx) => (
              <TreeNode
                key={child.id}
                node={child}
                fieldMap={fieldMap}
                selectedNodeId={selectedNodeId}
                onSelectNode={onSelectNode}
                depth={depth + 1}
                isLast={idx === node.children.length - 1}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }

  if (node.kind === 'not') {
    return (
      <li role="treeitem" aria-expanded={expanded} className="space-y-1">
        <div className="flex items-center gap-1">
          {depth > 0 && (
            <span className="font-mono text-xs text-[#475569] select-none shrink-0" aria-hidden="true">
              {connector}
            </span>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} NOT expression`}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171C26] cursor-pointer shrink-0"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectNode(node.id)}
            aria-pressed={isSelected}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 font-mono text-xs font-semibold transition-colors cursor-pointer',
              isSelected
                ? 'border-[#8B5CF6] bg-[#2A1619] text-[#F1F5F9]'
                : 'border-[#4E2328] bg-[#1E1214] text-[#F87171] hover:border-[#F87171]',
            )}
          >
            NOT
          </button>
        </div>

        {expanded && (
          <ul role="group" className="ml-5 space-y-1 border-l border-[#252C38] pl-2.5">
            <TreeNode
              node={node.child}
              fieldMap={fieldMap}
              selectedNodeId={selectedNodeId}
              onSelectNode={onSelectNode}
              depth={depth + 1}
              isLast
            />
          </ul>
        )}
      </li>
    );
  }

  const field = fieldMap.get(node.fieldId);
  const label = field?.label ?? node.fieldId;
  let text: string;
  if (node.kind === 'boolean_predicate') {
    text = `${label} = ${node.expected ? 'true' : 'false'}`;
  } else {
    const sym = COMPARISON_OPERATOR_SYMBOLS[node.operator];
    let val = '';
    if (node.value.kind === 'boolean') {
      val = node.value.value ? 'true' : 'false';
    } else if (node.value.kind === 'enum') {
      val = `"${node.value.value}"`;
    } else {
      val = formatExactValueWithUnit(node.value.raw, field?.unit);
    }
    text = `${label} ${sym} ${val}`;
  }

  return (
    <li role="treeitem" className="flex items-center gap-1">
      {depth > 0 && (
        <span className="font-mono text-xs text-[#475569] select-none shrink-0" aria-hidden="true">
          {connector}
        </span>
      )}
      <button
        type="button"
        onClick={() => onSelectNode(node.id)}
        aria-pressed={isSelected}
        className={cn(
          'rounded-[4px] border px-2 py-0.5 font-mono text-xs text-left transition-colors cursor-pointer',
          isSelected
            ? 'border-[#8B5CF6] bg-[#181428] text-[#F1F5F9]'
            : 'border-[#252C38] bg-[#090B10] text-[#CBD5E1] hover:border-[#343E4F] hover:text-[#F1F5F9]',
        )}
      >
        {text}
      </button>
    </li>
  );
}

export function ExpressionTreeView({
  expression,
  fields,
  selectedNodeId,
  onSelectNode,
}: ExpressionTreeViewProps) {
  const fieldMap = new Map(fields.map((field) => [field.id, field]));

  return (
    <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-4 overflow-x-auto">
      <ul role="tree" aria-label="Canonical logical expression tree" className="space-y-1.5">
        <TreeNode
          node={expression}
          fieldMap={fieldMap}
          selectedNodeId={selectedNodeId}
          onSelectNode={onSelectNode}
          depth={0}
          isLast
        />
      </ul>
    </div>
  );
}
