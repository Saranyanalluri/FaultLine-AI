import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Button, IconButton, StatusBadge } from '../../../components/ui';
import {
  ApplicantCase,
  ApplicantFactEntry,
  FactState,
  PolicyDocument,
  PolicyField,
} from '../../../types';
import {
  createStableNodeId,
  FORMAL_VERDICT_META,
} from '../../../utils';

export interface ApplicantFactEditorProps {
  policy: PolicyDocument;
  applicantCase: ApplicantCase;
  referenceCases: readonly ApplicantCase[];
  onLoadReferenceCase: (refCase: ApplicantCase) => void;
  onChangeCase: (next: ApplicantCase) => void;
}

function getDefaultAssertionValue(field: PolicyField): string {
  switch (field.type) {
    case 'boolean':
      return 'true';
    case 'integer':
      return field.min ?? '0';
    case 'decimal':
      return field.min ?? '0.0';
    case 'enum':
      return field.enumValues?.[0] ?? '';
  }
}

export function ApplicantFactEditor({
  policy,
  applicantCase,
  referenceCases,
  onLoadReferenceCase,
  onChangeCase,
}: ApplicantFactEditorProps) {
  const entryMap = new Map<string, ApplicantFactEntry>(
    applicantCase.facts.map((entry) => [entry.fieldId, entry]),
  );

  const mutateWithInvalidation = (
    nextFacts: readonly ApplicantFactEntry[],
    reason = 'Applicant facts were modified after loading the reference case.',
  ) => {
    const nextExpectation = applicantCase.referenceExpectation
      ? {
          ...applicantCase.referenceExpectation,
          applicable: false,
          invalidatedReason: reason,
        }
      : undefined;

    onChangeCase({
      ...applicantCase,
      provenance:
        applicantCase.provenance === 'handcrafted_reference'
          ? 'local_draft'
          : applicantCase.provenance,
      facts: nextFacts,
      ...(nextExpectation ? { referenceExpectation: nextExpectation } : {}),
    });
  };

  const upsertFactEntry = (fieldId: string, updater: (current: ApplicantFactEntry) => ApplicantFactEntry) => {
    const existing = entryMap.get(fieldId) ?? {
      fieldId,
      state: 'MISSING' as FactState,
      assertions: [],
    };
    const updated = updater(existing);
    const hasExisting = applicantCase.facts.some((item) => item.fieldId === fieldId);
    const nextFacts = hasExisting
      ? applicantCase.facts.map((item) => (item.fieldId === fieldId ? updated : item))
      : [...applicantCase.facts, updated];
    mutateWithInvalidation(nextFacts);
  };

  const handleStateChange = (field: PolicyField, nextState: FactState) => {
    upsertFactEntry(field.id, (current) => {
      if (nextState === 'MISSING') {
        return { fieldId: field.id, state: 'MISSING', assertions: [] };
      }
      if (nextState === 'KNOWN') {
        const first = current.assertions[0] ?? {
          id: createStableNodeId('assert'),
          value: getDefaultAssertionValue(field),
          sourceLabel: 'Manual entry',
        };
        return { fieldId: field.id, state: 'KNOWN', assertions: [first] };
      }
      // CONFLICTING requires >= 2 independent assertions; never auto-resolve.
      const base = [...current.assertions];
      while (base.length < 2) {
        base.push({
          id: createStableNodeId('assert'),
          value: getDefaultAssertionValue(field),
          sourceLabel: `Source ${base.length + 1}`,
        });
      }
      return { fieldId: field.id, state: 'CONFLICTING', assertions: base };
    });
  };

  return (
    <div className="space-y-4">
      {referenceCases.length > 0 && (
        <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#F1F5F9]">
              Handcrafted reference cases
            </h3>
            <span className="text-[11px] text-[#94A3B8]">
              Handcrafted reference expectations — not solver-verified.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {referenceCases.map((refCase) => {
              const isLoaded = applicantCase.caseId === refCase.caseId;
              const verdictMeta = refCase.referenceExpectation
                ? FORMAL_VERDICT_META[refCase.referenceExpectation.verdict]
                : null;
              return (
                <button
                  key={refCase.caseId}
                  type="button"
                  onClick={() => onLoadReferenceCase(refCase)}
                  aria-pressed={isLoaded}
                  className={`inline-flex items-center gap-2 rounded-[6px] border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                    isLoaded
                      ? 'border-[#8B5CF6] bg-[#181428] text-[#F1F5F9]'
                      : 'border-[#252C38] bg-[#11151D] text-[#CBD5E1] hover:border-[#343E4F]'
                  }`}
                >
                  <span>{refCase.label.split(':')[0]}</span>
                  {verdictMeta && (
                    <span className="font-mono text-[10px] text-[#94A3B8]">
                      ({verdictMeta.code})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {applicantCase.referenceExpectation && (
        <div
          className={`rounded-[6px] border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            applicantCase.referenceExpectation.applicable
              ? 'border-[#1E3A5F] bg-[#101A27] text-[#BFDBFE]'
              : 'border-[#4D3B18] bg-[#1D180F] text-[#FDE68A]'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-medium">
                {applicantCase.referenceExpectation.applicable
                  ? `Reference expectation: ${applicantCase.referenceExpectation.verdict} — ${applicantCase.referenceExpectation.label}`
                  : `Original expectation (${applicantCase.referenceExpectation.verdict}) is no longer applicable`}
              </p>
              {!applicantCase.referenceExpectation.applicable && (
                <p className="text-[11px] opacity-90">
                  {applicantCase.referenceExpectation.invalidatedReason ??
                    'Case or policy changed. The frontend does not compute replacement verdicts.'}
                </p>
              )}
            </div>
          </div>
          <StatusBadge
            tone={applicantCase.referenceExpectation.applicable ? 'info' : 'uncertainty'}
            label={
              applicantCase.referenceExpectation.applicable
                ? 'Not solver-verified'
                : 'Expectation invalidated'
            }
          />
        </div>
      )}

      <div className="space-y-3">
        {policy.fields.map((field) => {
          const entry = entryMap.get(field.id) ?? {
            fieldId: field.id,
            state: 'MISSING' as FactState,
            assertions: [],
          };

          return (
            <div
              key={field.id}
              className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-[#F1F5F9]">{field.label}</span>
                    <code className="font-mono text-[11px] text-[#94A3B8]">{field.id}</code>
                    <span className="font-mono text-[10px] text-[#8294AD]">({field.type})</span>
                  </div>
                  {field.unit && (
                    <p className="text-[11px] font-mono text-[#94A3B8]">Unit: {field.unit}</p>
                  )}
                </div>

                <div
                  role="group"
                  aria-label={`Fact state for ${field.label}`}
                  className="flex items-center gap-1 rounded-[6px] border border-[#252C38] bg-[#11151D] p-0.5"
                >
                  {(['KNOWN', 'MISSING', 'CONFLICTING'] as const).map((state) => (
                    <button
                      key={state}
                      type="button"
                      aria-pressed={entry.state === state}
                      onClick={() => handleStateChange(field, state)}
                      className={`rounded-[4px] px-2 py-1 font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                        entry.state === state
                          ? state === 'CONFLICTING'
                            ? 'bg-[#2A1619] text-[#F87171]'
                            : state === 'MISSING'
                              ? 'bg-[#1D180F] text-[#FBBF24]'
                              : 'bg-[#0D1E19] text-[#34D399]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {state}
                    </button>
                  ))}
                </div>
              </div>

              {entry.state === 'MISSING' ? (
                <p className="text-xs text-[#94A3B8] italic">
                  No value asserted. Missing is preserved explicitly and never coerced to 0, false,
                  or an empty string.
                </p>
              ) : (
                <div className="space-y-2">
                  {entry.assertions.map((assertion, idx) => (
                    <div
                      key={assertion.id}
                      className="flex flex-wrap items-center gap-2 rounded-[4px] border border-[#252C38] bg-[#11151D] p-2"
                    >
                      <span className="font-mono text-[10px] text-[#8294AD] shrink-0">
                        #{idx + 1}
                      </span>

                      {field.type === 'boolean' ? (
                        <select
                          aria-label={`${field.label} assertion ${idx + 1} value`}
                          value={assertion.value}
                          onChange={(event) =>
                            upsertFactEntry(field.id, (curr) => ({
                              ...curr,
                              assertions: curr.assertions.map((a) =>
                                a.id === assertion.id ? { ...a, value: event.target.value } : a,
                              ),
                            }))
                          }
                          className="h-8 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 font-mono text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
                        >
                          <option value="true">true</option>
                          <option value="false">false</option>
                        </select>
                      ) : field.type === 'enum' ? (
                        <select
                          aria-label={`${field.label} assertion ${idx + 1} value`}
                          value={assertion.value}
                          onChange={(event) =>
                            upsertFactEntry(field.id, (curr) => ({
                              ...curr,
                              assertions: curr.assertions.map((a) =>
                                a.id === assertion.id ? { ...a, value: event.target.value } : a,
                              ),
                            }))
                          }
                          className="h-8 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 font-mono text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
                        >
                          {(field.enumValues ?? []).map((val) => (
                            <option key={val} value={val}>
                              {val}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          inputMode={field.type === 'integer' ? 'numeric' : 'decimal'}
                          aria-label={`${field.label} assertion ${idx + 1} exact value`}
                          value={assertion.value}
                          onChange={(event) =>
                            upsertFactEntry(field.id, (curr) => ({
                              ...curr,
                              assertions: curr.assertions.map((a) =>
                                a.id === assertion.id ? { ...a, value: event.target.value } : a,
                              ),
                            }))
                          }
                          placeholder={field.type === 'integer' ? 'e.g. 400000' : 'e.g. 8.6'}
                          className="h-8 w-36 rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 font-mono text-xs text-[#F1F5F9] focus:border-[#8B5CF6]"
                        />
                      )}

                      <input
                        type="text"
                        aria-label={`${field.label} assertion ${idx + 1} source label`}
                        value={assertion.sourceLabel ?? ''}
                        onChange={(event) =>
                          upsertFactEntry(field.id, (curr) => ({
                            ...curr,
                            assertions: curr.assertions.map((a) =>
                              a.id === assertion.id
                                ? { ...a, sourceLabel: event.target.value }
                                : a,
                            ),
                          }))
                        }
                        placeholder="Synthetic source label"
                        className="h-8 flex-1 min-w-[140px] rounded-[4px] border border-[#252C38] bg-[#090B10] px-2 text-xs text-[#CBD5E1] placeholder:text-[#8294AD] focus:border-[#8B5CF6]"
                      />

                      {entry.state === 'CONFLICTING' && entry.assertions.length > 2 && (
                        <IconButton
                          label={`Remove assertion ${idx + 1}`}
                          variant="danger"
                          size="sm"
                          className="h-7 w-7"
                          icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                          onClick={() =>
                            upsertFactEntry(field.id, (curr) => ({
                              ...curr,
                              assertions: curr.assertions.filter((a) => a.id !== assertion.id),
                            }))
                          }
                        />
                      )}
                    </div>
                  ))}

                  {entry.state === 'CONFLICTING' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() =>
                        upsertFactEntry(field.id, (curr) => ({
                          ...curr,
                          assertions: [
                            ...curr.assertions,
                            {
                              id: createStableNodeId('assert'),
                              value: getDefaultAssertionValue(field),
                              sourceLabel: `Source ${curr.assertions.length + 1}`,
                            },
                          ],
                        }))
                      }
                    >
                      Add conflicting assertion
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
