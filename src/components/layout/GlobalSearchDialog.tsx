import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { searchNavigationItems } from '../../app/navigation';
import { cn } from '../../utils';
import { Dialog, NavIcon } from '../ui';

export interface GlobalSearchDialogProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalSearchDialog({ open, onClose }: GlobalSearchDialogProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();

  const results = useMemo(() => searchNavigationItems(query), [query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 10);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleSelect = (path: string) => {
    onClose();
    navigate(path);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (results.length === 0) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      const selected = results[activeIndex];
      if (selected) {
        event.preventDefault();
        handleSelect(selected.path);
      }
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Search modules"
      description="Jump directly to any of the twelve FaultLine AI research modules."
      size="md"
    >
      <div className="space-y-4" onKeyDown={handleKeyDown}>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter by module name, keyword, or path..."
            aria-label="Filter navigation destinations"
            className="h-10 w-full rounded-[6px] border border-[#252C38] bg-[#090B10] pl-9 pr-3 text-sm text-[#F1F5F9] placeholder:text-[#8294AD] focus:border-[#8B5CF6]"
          />
        </div>

        <div role="listbox" aria-label="Matching modules" className="max-h-72 overflow-y-auto space-y-1">
          {results.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#94A3B8]">
              No modules match &ldquo;{query}&rdquo;.
            </p>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(item.path)}
                  className={cn(
                    'flex w-full items-start justify-between gap-3 rounded-[6px] border px-3 py-2.5 text-left transition-colors cursor-pointer',
                    isSelected
                      ? 'border-[#343E4F] bg-[#171C26] text-[#F1F5F9]'
                      : 'border-transparent bg-transparent text-[#CBD5E1] hover:bg-[#171C26]/60',
                  )}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <NavIcon
                      name={item.icon}
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0',
                        isSelected ? 'text-[#8B5CF6]' : 'text-[#94A3B8]',
                      )}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[#F1F5F9]">{item.label}</span>
                        <span className="text-[11px] text-[#8294AD]">{item.groupLabel}</span>
                      </div>
                      <p className="truncate text-xs text-[#94A3B8]">{item.description}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 pt-0.5">
                    <span className="hidden sm:inline font-mono text-[11px] text-[#8294AD]">
                      {item.path}
                    </span>
                    <ArrowRight
                      className={cn(
                        'h-3.5 w-3.5',
                        isSelected ? 'text-[#8B5CF6]' : 'text-[#8294AD]',
                      )}
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#252C38] pt-3 text-xs text-[#94A3B8]">
          <span>Use arrow keys to select, Enter to open, Escape to close.</span>
          <span className="font-mono tabular-nums">{results.length} matches</span>
        </div>
      </div>
    </Dialog>
  );
}
