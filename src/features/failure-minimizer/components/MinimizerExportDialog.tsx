import { AlertTriangle, Download, ShieldCheck } from 'lucide-react';
import { Button, CodeBlock, Dialog, StatusBadge } from '../../../components/ui';
import { DataProvenance, FailureMinimizationRecord } from '../../../types';
import { getMinimizerExportFilename, serializeMinimizerExport } from '../../../utils';

export interface MinimizerExportDialogProps {
  open: boolean;
  onClose: () => void;
  record: FailureMinimizationRecord | null;
}

export function MinimizerExportDialog({
  open,
  onClose,
  record,
}: MinimizerExportDialogProps) {
  if (!record) return null;

  const filename = getMinimizerExportFilename(record);
  const payload = serializeMinimizerExport(record);
  const isDemo = record.provenance === DataProvenance.DEMO_FIXTURE;

  const handleDownload = () => {
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Export Minimization Record — ${record.sourceCaseId}`}
      description="Download a credential-free JSON envelope containing the policy snapshot, fact diff, clause diff, reduction trace, and minimality status."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleDownload}
            leadingIcon={<Download className="h-4 w-4" aria-hidden="true" />}
          >
            Download JSON
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            tone="verified"
            label="Credentials excluded"
            icon={<ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          />
          {isDemo && (
            <StatusBadge
              tone="uncertainty"
              label="DEMO_FIXTURE (demo- filename prefix)"
              icon={<AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            />
          )}
        </div>
        <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] p-3 text-xs text-[#CBD5E1]">
          <span className="font-medium text-[#F1F5F9]">Output filename:</span>{' '}
          <span className="font-mono">{filename}</span>
        </div>
        <CodeBlock title="Export preview" language="json" code={payload} />
      </div>
    </Dialog>
  );
}
