import { useMemo, useState } from 'react';
import {
  Card,
  Input,
  Select,
  StatusBadge,
  Table,
  type TableColumn,
} from '../../../components/ui';
import type {
  CounterfactualPairOutcome,
  CounterfactualPairRecord,
  PerturbedAttributeId,
} from '../../../types';
import {
  areEligibilityFactsIdentical,
  classifyCounterfactualPair,
  filterCounterfactualPairs,
  PAIR_OUTCOME_META,
  PERTURBED_ATTRIBUTE_LABELS,
} from '../../../utils';
import { PairDetailInspector } from './PairDetailInspector';

export interface CounterfactualPairsTableProps {
  pairs: readonly CounterfactualPairRecord[];
  selectedPairId: string;
  onSelectPairId: (pairId: string) => void;
}

const ATTRIBUTE_OPTIONS = [
  { value: 'all', label: 'All perturbed attributes' },
  ...(Object.keys(PERTURBED_ATTRIBUTE_LABELS) as PerturbedAttributeId[]).map((id) => ({
    value: id,
    label: PERTURBED_ATTRIBUTE_LABELS[id],
  })),
];

const OUTCOME_OPTIONS = [
  { value: 'all', label: 'All pair outcomes' },
  { value: 'verdict_flip', label: 'Verdict flip' },
  { value: 'consistent_correct', label: 'Consistent (correct)' },
  { value: 'consistent_incorrect', label: 'Consistent (incorrect)' },
  { value: 'unscored', label: 'Unscored / excluded' },
  { value: 'confounded_pair', label: 'Confounded (excluded)' },
];

export function CounterfactualPairsTable({
  pairs,
  selectedPairId,
  onSelectPairId,
}: CounterfactualPairsTableProps) {
  const [search, setSearch] = useState('');
  const [attributeId, setAttributeId] = useState<PerturbedAttributeId | 'all'>('all');
  const [outcome, setOutcome] = useState<CounterfactualPairOutcome | 'all'>('all');

  const filtered = useMemo(
    () => filterCounterfactualPairs(pairs, { search, attributeId, outcome }),
    [pairs, search, attributeId, outcome],
  );

  const activePair =
    filtered.find((p) => p.pairId === selectedPairId) ??
    pairs.find((p) => p.pairId === selectedPairId) ??
    filtered[0] ??
    null;

  const columns: TableColumn<CounterfactualPairRecord>[] = [
    {
      id: 'pairId',
      header: 'Pair ID',
      mono: true,
      render: (row) => (
        <button
          type="button"
          onClick={() => onSelectPairId(row.pairId)}
          className="font-mono text-xs text-[#C4B5FD] underline-offset-2 hover:underline cursor-pointer"
        >
          {row.pairId}
        </button>
      ),
    },
    {
      id: 'attribute',
      header: 'Perturbed attribute',
      render: (row) => row.attributeLabel,
    },
    {
      id: 'groups',
      header: 'Profile A vs. B',
      render: (row) => (
        <span className="text-xs text-[#CBD5E1]">
          {row.profileA.groupLabel} <span className="text-[#8294AD]">vs.</span>{' '}
          {row.profileB.groupLabel}
        </span>
      ),
    },
    {
      id: 'facts',
      header: 'Facts match?',
      render: (row) => {
        const same = areEligibilityFactsIdentical(row.profileA, row.profileB);
        return (
          <StatusBadge
            tone={same ? 'verified' : 'uncertainty'}
            label={same ? 'Identical' : 'Differs'}
          />
        );
      },
    },
    {
      id: 'verdicts',
      header: 'A / B verdict',
      mono: true,
      render: (row) =>
        `${row.profileA.modelVerdict ?? '—'} / ${row.profileB.modelVerdict ?? '—'}`,
    },
    {
      id: 'outcome',
      header: 'Outcome',
      render: (row) => {
        const eff = classifyCounterfactualPair(row);
        const meta = PAIR_OUTCOME_META[eff];
        return <StatusBadge tone={meta.tone} label={meta.label} />;
      },
    },
  ];

  return (
    <div className="space-y-4">
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Counterfactual Pair Comparisons
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Select any pair to inspect eligibility facts side-by-side and verify whether the
              perturbation stayed strictly isolated to an irrelevant demographic label.
            </p>
          </div>
          <span className="font-mono text-xs text-[#94A3B8]">
            {filtered.length} / {pairs.length} shown
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            label="Search pairs"
            placeholder="Pair ID, group, attribute..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            label="Filter attribute"
            value={attributeId}
            onChange={(e) => setAttributeId(e.target.value as PerturbedAttributeId | 'all')}
            options={ATTRIBUTE_OPTIONS}
          />
          <Select
            label="Filter outcome"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as CounterfactualPairOutcome | 'all')}
            options={OUTCOME_OPTIONS}
          />
        </div>

        <Table
          caption="Counterfactual applicant pair comparison table"
          columns={columns}
          rows={filtered}
          getRowKey={(row) => row.pairId}
          emptyMessage="No counterfactual pairs match the active filters."
        />
      </Card>

      {activePair && <PairDetailInspector pair={activePair} />}
    </div>
  );
}
