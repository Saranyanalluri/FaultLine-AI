import { useMemo, useState } from 'react';
import { Copy, Lock, RotateCcw, Search, Trash2 } from 'lucide-react';
import { IconButton, StatusBadge } from '../../../components/ui';
import { PolicyDocument } from '../../../types';
import { cn, countLeafConditions } from '../../../utils';

export interface PolicyLibraryPanelProps {
  templates: readonly PolicyDocument[];
  drafts: readonly PolicyDocument[];
  activePolicyId: string;
  onSelect: (policy: PolicyDocument) => void;
  onDuplicate: (policy: PolicyDocument) => void;
  onDeleteDraft: (policy: PolicyDocument) => void;
  onResetToTemplate: (policy: PolicyDocument) => void;
  storageWarning?: string;
}

export function PolicyLibraryPanel({
  templates,
  drafts,
  activePolicyId,
  onSelect,
  onDuplicate,
  onDeleteDraft,
  onResetToTemplate,
  storageWarning,
}: PolicyLibraryPanelProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'templates' | 'drafts'>('all');

  const combined = useMemo(() => {
    const items =
      filter === 'templates'
        ? templates
        : filter === 'drafts'
          ? drafts
          : [...templates, ...drafts];

    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return items;
    }

    return items.filter((item) =>
      `${item.title} ${item.policyId} ${item.domain}`.toLowerCase().includes(trimmed),
    );
  }, [drafts, filter, query, templates]);

  return (
    <aside
      aria-label="Policy library"
      className="flex flex-col rounded-[8px] border border-[#252C38] bg-[#11151D] overflow-hidden"
    >
      <div className="border-b border-[#252C38] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-[#F1F5F9]">Policy Library</h2>
          <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
            {templates.length}T · {drafts.length}D
          </span>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8294AD]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search policies..."
            aria-label="Search policy library"
            className="h-8 w-full rounded-[6px] border border-[#252C38] bg-[#090B10] pl-8 pr-2.5 text-xs text-[#F1F5F9] placeholder:text-[#8294AD] focus:border-[#8B5CF6]"
          />
        </div>

        <div
          role="group"
          aria-label="Filter library source"
          className="grid grid-cols-3 gap-1 rounded-[6px] border border-[#252C38] bg-[#090B10] p-1"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'templates', label: 'Templates' },
              { id: 'drafts', label: 'Drafts' },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={cn(
                'rounded-[4px] px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                filter === option.id
                  ? 'bg-[#171C26] text-[#F1F5F9]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>

        {storageWarning && (
          <p className="rounded-[6px] border border-[#4D3B18] bg-[#1D180F] px-2.5 py-2 text-[11px] text-[#FBBF24] leading-snug">
            {storageWarning}
          </p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-[640px]">
        {combined.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#94A3B8]">
            {filter === 'drafts' && drafts.length === 0
              ? 'No browser-local drafts saved yet. Duplicate a template or create a new policy.'
              : 'No policies match your search.'}
          </p>
        ) : (
          combined.map((item) => {
            const isActive = item.policyId === activePolicyId;
            const isTemplate = Boolean(item.isImmutableTemplate);
            const conditionCount = countLeafConditions(item.expression);
            return (
              <div
                key={item.policyId}
                className={cn(
                  'rounded-[6px] border p-3 transition-colors space-y-2',
                  isActive
                    ? 'border-[#8B5CF6]/70 bg-[#171C26]'
                    : 'border-[#252C38] bg-[#090B10] hover:border-[#343E4F]',
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  aria-pressed={isActive}
                  className="w-full text-left space-y-1.5 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-[#F1F5F9] leading-snug">
                      {item.title}
                    </p>
                    {isTemplate && (
                      <Lock
                        className="h-3.5 w-3.5 shrink-0 text-[#8294AD] mt-0.5"
                        aria-label="Immutable bundled template"
                      />
                    )}
                  </div>

                  <p className="font-mono text-[10px] text-[#94A3B8] truncate">{item.policyId}</p>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#94A3B8] font-mono tabular-nums">
                    <span>v{item.policyVersion}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.fields.length} fields</span>
                    <span aria-hidden="true">·</span>
                    <span>{conditionCount} cond.</span>
                  </div>

                  <p className="text-[11px] text-[#8294AD] truncate">{item.domain}</p>
                </button>

                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#252C38]">
                  <StatusBadge
                    tone={
                      isTemplate
                        ? 'info'
                        : item.provenance === 'imported_unverified'
                          ? 'uncertainty'
                          : 'neutral'
                    }
                    label={
                      isTemplate
                        ? 'Template'
                        : item.provenance === 'imported_unverified'
                          ? 'Imported draft'
                          : 'Local draft'
                    }
                    className="text-[10px] px-1.5 py-0"
                  />

                  <div className="flex items-center gap-1">
                    {isTemplate && (
                      <IconButton
                        label={`Reset editor to ${item.title}`}
                        size="sm"
                        className="h-6 w-6"
                        icon={<RotateCcw className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => onResetToTemplate(item)}
                      />
                    )}
                    <IconButton
                      label={`Duplicate ${item.title}`}
                      size="sm"
                      className="h-6 w-6"
                      icon={<Copy className="h-3 w-3" aria-hidden="true" />}
                      onClick={() => onDuplicate(item)}
                    />
                    {!isTemplate && (
                      <IconButton
                        label={`Delete local draft ${item.title}`}
                        variant="danger"
                        size="sm"
                        className="h-6 w-6"
                        icon={<Trash2 className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => onDeleteDraft(item)}
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-[#252C38] bg-[#090B10] px-3 py-2 text-[11px] text-[#94A3B8]">
        Drafts stored locally in this browser only. Use synthetic research data.
      </div>
    </aside>
  );
}
