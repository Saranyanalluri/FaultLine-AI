import { AlertTriangle, Download, ShieldCheck } from 'lucide-react';
import { Button, CodeBlock, Dialog, StatusBadge } from '../../../components/ui';
import { DataProvenance, FailureEvidenceRecord } from '../../../types';
import { getEvidenceExportFilename, serializeEvidenceExport } from '../../../utils';

export interface EvidenceExportDialogProps {
  open: boolean;
  onClose: () => void;
  record: FailureEvidenceRecord | null;
}

export function EvidenceExportDialog({
  open,
  onClose,
  record,
}: EvidenceExportDialogProps) {
  if (!record) {
    return null;
  }

  const filename = getEvidenceExportFilename(record);
  const jsonPayload = serializeEvidenceExport(record);
  const isDemo = record.provenance === DataProvenance.DEMO_FIXTURE;

  const handleDownload = () => {
    const blob = new Blob([jsonPayload], { type: 'application/json;charset=utf-8' });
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
      title={`Export Case Evidence — ${record.caseId}`}
      description="Download a versioned, credential-free JSON evidence envelope preserving exact provenance and missing null fields."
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

        <div className="rounded-[6px] border border-[#252C38] bg-[#171C26] p-3.5 text-xs text-[#CBD5E1] space-y-1.5">
          <div>
            <span className="font-medium text-[#F1F5F9]">Output filename:</span>{' '}
            <span className="font-mono text-[#E2E8F0]">{filename}</span>
          </div>
          <div>
            <span className="font-medium text-[#F1F5F9]">Included sections:</span> Policy snapshot,
            applicant facts, prompt and raw response, parsing status, Query A/B records, witnesses,
            unsatisfiable core (null when absent), execution timeline, and reproducibility manifest.
          </div>
        </div>

        <CodeBlock
          title="Export preview (excerpt / full envelope)"
          language="json"
          code={jsonPayload}
        />
      </div>
    </Dialog>
  );
}
