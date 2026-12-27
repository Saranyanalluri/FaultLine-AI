import { AlertTriangle, Download, ShieldCheck } from 'lucide-react';
import { Button, CodeBlock, Dialog, StatusBadge } from '../../../components/ui';
import { DataProvenance, type CorrectionRunRecord } from '../../../types';
import { getCorrectionExportFilename, serializeCorrectionExport } from '../../../utils';

export interface CorrectionExportDialogProps {
  open: boolean;
  onClose: () => void;
  run: CorrectionRunRecord | null;
}

export function CorrectionExportDialog({
  open,
  onClose,
  run,
}: CorrectionExportDialogProps) {
  if (!run) return null;

  const filename = getCorrectionExportFilename(run);
  const payload = serializeCorrectionExport(run);
  const isDemo = run.provenance === DataProvenance.DEMO_FIXTURE;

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
      title={`Export Correction Run — ${run.runId}`}
      description="Download a credential-free JSON envelope preserving Population A denominators, guidance disclosure classifications, attempt traces, and resource totals."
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
