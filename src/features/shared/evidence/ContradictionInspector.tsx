import { AlertTriangle, CircleSlash, Scale } from 'lucide-react';
import { Card, StatusBadge } from '../../../components/ui';
import { ApplicantFactEntry, PolicyDocument, UnsatCoreRecord } from '../../../types';

export interface ContradictionInspectorProps {
  policy: PolicyDocument;
  facts: readonly ApplicantFactEntry[];
  unsatCore: UnsatCoreRecord | null;
}

export function ContradictionInspector({
  policy,
  facts,
  unsatCore,
}: ContradictionInspectorProps) {
  const conflictingFacts = facts.filter((f) => f.state === 'CONFLICTING');
  const fieldMap = new Map(policy.fields.map((f) => [f.id, f]));
  const constrainedFields = policy.fields.filter(
    (f) => f.min !== undefined || f.max !== undefined || (f.enumValues?.length ?? 0) > 0,
  );

  return (
    <Card padding="md" className="space-y-5">
      <div className="space-y-1">
        <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
          Contradiction & Unsatisfiable Core Inspector
        </h3>
        <p className="text-xs text-[#94A3B8] leading-relaxed">
          Observed conflicting assertions in input facts are shown separately from a
          solver-generated unsatisfiable core.
        </p>
      </div>

      <div className="space-y-2.5">
        <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
          Observed Conflicting Assertions
        </div>
        {conflictingFacts.length === 0 ? (
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] px-3.5 py-3 text-xs text-[#94A3B8]">
            No multi-assertion field conflicts are flagged in the applicant facts for this case.
          </div>
        ) : (
          <div className="space-y-3">
            {conflictingFacts.map((entry) => {
              const field = fieldMap.get(entry.fieldId);
              return (
                <div
                  key={entry.fieldId}
                  className="rounded-[6px] border border-[#43306E] bg-[#181428] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F1F5F9]">
                      {field?.label ?? entry.fieldId}
                    </span>
                    <StatusBadge
                      tone="accent"
                      label="CONFLICTING"
                      icon={<Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      mono
                    />
                  </div>
                  <ul className="space-y-1.5 text-xs">
                    {entry.assertions.map((assertion) => (
                      <li
                        key={assertion.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#252C38] bg-[#090B10] px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-[#94A3B8]">
                            {assertion.id}
                          </span>
                          <span className="font-mono font-semibold text-[#F1F5F9]">
                            {assertion.value}
                            {field?.unit ? ` ${field.unit}` : ''}
                          </span>
                        </div>
                        <span className="text-[#CBD5E1]">
                          Source: {assertion.sourceLabel ?? 'Unlabelled source'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {constrainedFields.length > 0 && (
        <div className="space-y-2">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
            Declared Policy Domain Constraints
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {constrainedFields.map((field) => (
              <li
                key={field.id}
                className="rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2 text-xs text-[#CBD5E1]"
              >
                <span className="font-medium text-[#F1F5F9]">{field.label}:</span>{' '}
                <span className="font-mono text-[#94A3B8]">
                  {field.min !== undefined ? `min=${field.min}` : ''}
                  {field.min !== undefined && field.max !== undefined ? ', ' : ''}
                  {field.max !== undefined ? `max=${field.max}` : ''}
                  {field.enumValues ? `enum=[${field.enumValues.join(', ')}]` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <div className="font-mono text-[11px] uppercase tracking-wider text-[#94A3B8]">
          Solver Unsatisfiable Core
        </div>
        {unsatCore === null ? (
          <div className="flex items-start gap-2.5 rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 text-xs text-[#CBD5E1]">
            <CircleSlash className="h-4 w-4 shrink-0 text-[#94A3B8] mt-0.5" aria-hidden="true" />
            <span>
              Unsatisfiable core unavailable — formal verification has not been performed.
            </span>
          </div>
        ) : (
          <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-[#F1F5F9]">{unsatCore.coreId}</span>
              <StatusBadge
                tone={unsatCore.isProvenMinimal ? 'verified' : 'uncertainty'}
                label={
                  unsatCore.isProvenMinimal
                    ? 'Backend-proven minimal core'
                    : 'Minimality not proven'
                }
                icon={<AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              />
            </div>
            <ul className="space-y-1.5 text-xs">
              {unsatCore.clauses.map((clause) => (
                <li
                  key={clause.clauseId}
                  className="rounded-[4px] border border-[#252C38] bg-[#11151D] px-3 py-2"
                >
                  <div className="font-mono text-[11px] text-[#94A3B8]">{clause.clauseId}</div>
                  <div className="font-medium text-[#F1F5F9]">{clause.label}</div>
                  <div className="text-[#CBD5E1]">{clause.detail}</div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}
