import { Download } from 'lucide-react';
import { Button, CodeBlock, Dialog, StatusBadge } from '../../../components/ui';
import { DataProvenance, type RegistryExperimentRecord } from '../../../types';
import { getRegistryExportFilename, serializeRegistryExport } from '../../../utils';

export interface RegistryExportDialogProps {
  record: RegistryExperimentRecord | null;
  onClose: () => void;
  onDownloaded?: (filename: string) => void;
}

export function RegistryExportDialog({
  record,
  onClose,
  onDownloaded,
}: RegistryExportDialogProps) {
  if (!record) return null;

  const isDemo = record.provenance === DataProvenance.DEMO_FIXTURE;
  const filename = getRegistryExportFilename(record);
  const payload = serializeRegistryExport(record);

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
    onDownloaded?.(filename);
  };

  return (
    <Dialog
      open={Boolean(record)}
      onClose={onClose}
      title="Export Registry Record (JSON)"
      description="Preview the credential-free JSON export envelope before downloading."
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={handleDownload}
          >
            Download JSON
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="verified" label="Credentials excluded" />
          {isDemo && (
            <StatusBadge tone="uncertainty" label="DEMO_FIXTURE (demo- filename prefix)" />
          )}
          <span className="font-mono text-xs text-[#94A3B8]">{filename}</span>
        </div>

        <CodeBlock title="Export preview" code={payload} />
      </div>
    </Dialog>
  );
}
