import { ChangeEvent, useState } from 'react';
import { Upload } from 'lucide-react';
import { Button, Dialog, ErrorState, Textarea } from '../../../components/ui';
import { POLICY_LIMITS, PolicyDocument } from '../../../types';
import { importPolicyJson } from '../../../utils';

export interface ImportPolicyDialogProps {
  open: boolean;
  onClose: () => void;
  hasUnsavedOrActiveDraft: boolean;
  onConfirmImport: (policy: PolicyDocument) => void;
}

export function ImportPolicyDialog({
  open,
  onClose,
  hasUnsavedOrActiveDraft,
  onConfirmImport,
}: ImportPolicyDialogProps) {
  const [rawText, setRawText] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [pendingPolicy, setPendingPolicy] = useState<PolicyDocument | null>(null);

  const resetAndClose = () => {
    setRawText('');
    setErrors([]);
    setPendingPolicy(null);
    onClose();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    if (file.size > POLICY_LIMITS.maxImportBytes) {
      setErrors([
        `Selected file (${file.size} bytes) exceeds maximum allowed limit of ${POLICY_LIMITS.maxImportBytes} bytes (256 KiB).`,
      ]);
      setPendingPolicy(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawText(content);
      setErrors([]);
      setPendingPolicy(null);
    };
    reader.onerror = () => {
      setErrors(['Failed to read selected file.']);
    };
    reader.readAsText(file);
  };

  const handleValidate = () => {
    const result = importPolicyJson(rawText);
    if (!result.ok) {
      setErrors(result.errors);
      setPendingPolicy(null);
      return;
    }
    setErrors([]);
    if (hasUnsavedOrActiveDraft) {
      setPendingPolicy(result.policy);
      return;
    }
    onConfirmImport(result.policy);
    resetAndClose();
  };

  return (
    <Dialog
      open={open}
      onClose={resetAndClose}
      title="Import Policy JSON"
      description="All imported content is treated as untrusted, size-limited (256 KiB), schema-checked, and never executed as code."
      size="lg"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={resetAndClose}>
            Cancel
          </Button>
          {pendingPolicy ? (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onConfirmImport(pendingPolicy);
                resetAndClose();
              }}
            >
              Replace current editor policy
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              onClick={handleValidate}
              leadingIcon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Validate &amp; import
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
          <label
            htmlFor="policy-file-input"
            className="font-medium text-[#CBD5E1] cursor-pointer hover:text-[#F1F5F9]"
          >
            Choose a .json file (max 256 KiB)
          </label>
          <input
            id="policy-file-input"
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="text-xs text-[#94A3B8] file:mr-2 file:rounded-[4px] file:border file:border-[#252C38] file:bg-[#171C26] file:px-2.5 file:py-1 file:text-xs file:text-[#F1F5F9] file:cursor-pointer"
          />
        </div>

        <Textarea
          label="Or paste versioned Policy JSON"
          mono
          value={rawText}
          onChange={(event) => {
            setRawText(event.target.value);
            setErrors([]);
            setPendingPolicy(null);
          }}
          placeholder='{"envelopeType": "faultline_policy", "schemaVersion": "1.0.0-provisional", ...}'
          className="min-h-[200px]"
        />

        {errors.length > 0 && (
          <ErrorState
            title="Import rejected"
            description={errors.join(' ')}
          />
        )}

        {pendingPolicy && (
          <div className="rounded-[6px] border border-[#4D3B18] bg-[#1D180F] p-3.5 text-xs text-[#FDE68A] space-y-1">
            <p className="font-semibold">Confirm replacing active editor policy</p>
            <p>
              Valid structure detected for{' '}
              <code className="font-mono text-[#F1F5F9]">{pendingPolicy.title}</code> (
              <code className="font-mono">{pendingPolicy.policyId}</code>). Imported provenance will
              be preserved as <strong>imported_unverified</strong>.
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
