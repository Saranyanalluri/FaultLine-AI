import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import {
  Card,
  EmptyState,
  Input,
  Select,
  StatusBadge,
} from '../../../components/ui';
import { AdaptiveDecisionEvent } from '../../../types';
import { filterDecisionHistory, MUTATION_CATEGORY_CATALOG } from '../../../utils';

export interface AdaptiveDecisionHistoryProps {
  events: readonly AdaptiveDecisionEvent[];
}

export function AdaptiveDecisionHistory({ events }: AdaptiveDecisionHistoryProps) {
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');

  const categoryLabels = useMemo(
    () => new Map(MUTATION_CATEGORY_CATALOG.map((m) => [m.id, m.label])),
    [],
  );

  const uniqueCategories = useMemo(
    () => Array.from(new Set(events.map((e) => e.selectedCategory))),
    [events],
  );

  const filtered = useMemo(
    () => filterDecisionHistory(events, category, search),
    [events, category, search],
  );

  return (
    <Card padding="md" className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
          Adaptive Decision History
        </h2>
        <p className="text-xs text-[#94A3B8]">
          Chronological audit ledger explaining each sampling weight adjustment, observed failure
          rate, exploration bonus, and linked triggering case.
        </p>
      </div>

      {events.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="relative">
            <Input
              label="Search decisions"
              placeholder="Filter rationale or case ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
            <Search
              className="pointer-events-none absolute left-3 bottom-2.5 h-4 w-4 text-[#8294AD]"
              aria-hidden="true"
            />
          </div>
          <Select
            label="Mutation category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: 'all', label: 'All categories' },
              ...uniqueCategories.map((id) => ({
                value: id,
                label: categoryLabels.get(id) ?? id,
              })),
            ]}
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="No adaptive decision events recorded"
          description={
            events.length === 0
              ? 'Weight adjustment logs are populated when an adaptive search backend executes reweighting steps.'
              : 'No decision events match the active search or category filter.'
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-[6px] border border-[#252C38]">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[#252C38] bg-[#171C26] text-[#94A3B8]">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Step</th>
                <th className="px-3.5 py-2.5 font-medium">Calls</th>
                <th className="px-3.5 py-2.5 font-medium">Category</th>
                <th className="px-3.5 py-2.5 font-medium">Weight shift</th>
                <th className="px-3.5 py-2.5 font-medium">Failure rate / bonus</th>
                <th className="px-3.5 py-2.5 font-medium">Rationale</th>
                <th className="px-3.5 py-2.5 font-medium">Trigger case</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252C38] bg-[#090B10]">
              {filtered.map((event) => {
                const increased = event.updatedWeight > event.priorWeight;
                const decreased = event.updatedWeight < event.priorWeight;
                return (
                  <tr key={event.stepIndex}>
                    <td className="px-3.5 py-3 font-mono text-[#94A3B8] tabular-nums">
                      #{event.stepIndex}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[#F1F5F9] tabular-nums">
                      {event.modelCallsAtDecision}
                    </td>
                    <td className="px-3.5 py-3 font-medium text-[#F1F5F9] whitespace-nowrap">
                      {categoryLabels.get(event.selectedCategory) ?? event.selectedCategory}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      <StatusBadge
                        tone={increased ? 'verified' : decreased ? 'failure' : 'neutral'}
                        label={`${event.priorWeight.toFixed(2)} → ${event.updatedWeight.toFixed(2)}`}
                        mono
                      />
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[#CBD5E1] tabular-nums whitespace-nowrap">
                      {event.observedFailureRate !== null
                        ? `${(event.observedFailureRate * 100).toFixed(0)}%`
                        : '—'}{' '}
                      / {event.explorationBonus !== null ? `+${event.explorationBonus.toFixed(2)}` : '—'}
                    </td>
                    <td className="px-3.5 py-3 text-[#CBD5E1] max-w-[300px] leading-relaxed">
                      {event.rationale}
                    </td>
                    <td className="px-3.5 py-3 whitespace-nowrap">
                      {event.triggeredByCaseId ? (
                        <Link
                          to={`/failures?case=${encodeURIComponent(event.triggeredByCaseId)}`}
                          className="inline-flex items-center gap-1 font-mono text-[#C4B5FD] hover:text-[#E9D5FF]"
                        >
                          {event.triggeredByCaseId}
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      ) : (
                        <span className="text-[#8294AD]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
