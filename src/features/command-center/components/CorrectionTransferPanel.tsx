import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusBadge,
} from '../../../components/ui';
import {
  CohortMetricDatum,
  CommandCenterLoadState,
  CorrectionTransferSummary,
} from '../../../types';
import { formatMetricValue, formatRatio, PROVENANCE_META } from '../../../utils';

export interface CorrectionTransferPanelProps {
  data: CorrectionTransferSummary | null;
  loadState: CommandCenterLoadState;
  errorMessage?: string | null;
}

function CohortRow({ item }: { item: CohortMetricDatum }) {
  const accuracy = item.accuracyPercent;
  const isBaseline = item.deltaFromBaselinePp === 0 && item.deltaLabel?.includes('baseline');

  return (
    <div className="rounded-[6px] border border-[#252C38] bg-[#090B10] p-3.5 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-[#F1F5F9]">{item.label}</p>
        <div className="flex items-baseline gap-2 font-mono tabular-nums">
          <span className="text-lg font-semibold text-[#F1F5F9]">
            {accuracy !== null ? `${formatMetricValue(accuracy, 1)}%` : '—'}
          </span>
          <span className="text-xs text-[#94A3B8]">
            ({formatRatio(item.correctCount, item.totalCount)})
          </span>
        </div>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-[#171C26]" aria-hidden="true">
        {accuracy !== null && (
          <div
            className={
              item.population === 'correction_cohort'
                ? 'h-full bg-[#8B5CF6]'
                : 'h-full bg-[#34D399]'
            }
            style={{ width: `${Math.max(0, Math.min(100, accuracy))}%` }}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
        <span className="leading-snug">{item.note}</span>
        {item.deltaFromBaselinePp !== null && (
          <span className="font-mono tabular-nums text-[#CBD5E1] shrink-0">
            {isBaseline
              ? item.deltaLabel
              : `${formatMetricValue(item.deltaFromBaselinePp, 1, true)} pp ${item.deltaLabel ?? ''}`}
          </span>
        )}
      </div>
    </div>
  );
}

export function CorrectionTransferPanel({
  data,
  loadState,
  errorMessage,
}: CorrectionTransferPanelProps) {
  const provenanceMeta = data ? PROVENANCE_META[data.provenance] : null;

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Correction &amp; Transfer Preview</CardTitle>
            {provenanceMeta && (
              <StatusBadge tone={provenanceMeta.tone} label={provenanceMeta.label} />
            )}
          </div>
          <CardDescription>
            Two separate evaluation populations shown independently with exact denominators.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <Link to="/correction">
            <Button
              variant="ghost"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Correction Lab
            </Button>
          </Link>
          <Link to="/transfer">
            <Button
              variant="ghost"
              size="sm"
              trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Transfer Analysis
            </Button>
          </Link>
        </div>
      </CardHeader>

      <CardContent className="flex-1 space-y-4">
        {loadState === 'loading' ? (
          <LoadingState label="Loading correction and transfer populations" />
        ) : loadState === 'error' ? (
          <ErrorState
            title="Unable to load correction metrics"
            description={errorMessage ?? 'Cohort evaluation data could not be loaded.'}
          />
        ) : !data ? (
          <EmptyState
            title="No correction or transfer results loaded"
            description="Correction-cohort outcomes and held-out transfer outcomes remain separated until verified backend runs or Demonstration Mode fixtures are loaded."
          />
        ) : (
          <div className="space-y-5">
            <section aria-labelledby="correction-cohort-heading" className="space-y-2.5">
              <div className="space-y-0.5">
                <h3
                  id="correction-cohort-heading"
                  className="font-display text-xs font-semibold uppercase tracking-wider text-[#C4B5FD]"
                >
                  Population A · Correction Cohort (Previously Failing Cases)
                </h3>
                <p className="text-xs text-[#94A3B8]">{data.correctionPopulationNote}</p>
              </div>
              <div className="space-y-2">
                {data.correctionCohort.map((item) => (
                  <CohortRow key={item.id} item={item} />
                ))}
              </div>
            </section>

            <div className="border-t border-dashed border-[#343E4F]" aria-hidden="true" />

            <section aria-labelledby="transfer-cohort-heading" className="space-y-2.5">
              <div className="space-y-0.5">
                <h3
                  id="transfer-cohort-heading"
                  className="font-display text-xs font-semibold uppercase tracking-wider text-[#34D399]"
                >
                  Population B · Held-Out Transfer Set (Unseen Cases)
                </h3>
                <p className="text-xs text-[#94A3B8]">{data.transferPopulationNote}</p>
              </div>
              <div className="space-y-2">
                {data.heldOutTransfer.map((item) => (
                  <CohortRow key={item.id} item={item} />
                ))}
              </div>
            </section>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
