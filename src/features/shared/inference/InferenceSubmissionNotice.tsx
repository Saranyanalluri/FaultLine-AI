import { Card, Input } from '../../../components/ui';

interface InferenceSubmissionNoticeProps {
  reason: string;
  approval: { digest: string; error?: string; setDigest: (digest: string) => void } | null;
  submitting: boolean;
}

export function InferenceSubmissionNotice({ reason, approval, submitting }: InferenceSubmissionNoticeProps) {
  return (
    <Card padding="md" className="space-y-2 text-xs text-[#CBD5E1]">
      <p role="status">{reason}</p>
      {approval && (
        <Input
          label="Approved manifest SHA-256"
          value={approval.digest}
          onChange={(event) => approval.setDigest(event.target.value)}
          error={approval.error}
          disabled={submitting}
          autoComplete="off"
          spellCheck={false}
          mono
        />
      )}
    </Card>
  );
}
