import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input, Textarea } from '../../../components/ui';
import { EXPERIMENT_LIMITS, ExperimentConfig } from '../../../types';

export interface ExperimentIdentitySectionProps {
  config: ExperimentConfig;
  onChange: (patch: Partial<ExperimentConfig>) => void;
}

export function ExperimentIdentitySection({
  config,
  onChange,
}: ExperimentIdentitySectionProps) {
  const [tagInput, setTagInput] = useState('');

  const handleAddTag = () => {
    const trimmed = tagInput.trim().toLowerCase();
    if (!trimmed) return;
    if (config.tags.includes(trimmed) || config.tags.length >= EXPERIMENT_LIMITS.maxTags) {
      setTagInput('');
      return;
    }
    onChange({ tags: [...config.tags, trimmed] });
    setTagInput('');
  };

  const handleRemoveTag = (tag: string) => {
    onChange({ tags: config.tags.filter((item) => item !== tag) });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Experiment name"
          value={config.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="e.g., Scholarship Basic — Boundary & Missing Facts"
          error={!config.name.trim() ? 'Experiment name is required.' : undefined}
        />
        <Input
          label="Configuration schema version"
          value={config.schemaVersion}
          mono
          disabled
          helperText="Versioned provisional frontend contract."
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Local draft identifier"
          value={config.localDraftId}
          mono
          disabled
          helperText="Browser-local draft ID only (not a backend experiment ID)."
        />
        <Input
          label="Backend experiment identifier"
          value={config.backendExperimentId ?? 'Unassigned (assigned by backend)'}
          mono
          disabled
          helperText="No fake backend identifier is generated in preview mode."
        />
      </div>

      <Textarea
        label="Experiment description"
        value={config.description}
        onChange={(e) => onChange({ description: e.target.value })}
        placeholder="Describe the scope, assumptions, and experimental protocol."
      />

      <Textarea
        label="Research objective"
        value={config.researchObjective}
        onChange={(e) => onChange({ researchObjective: e.target.value })}
        placeholder="State the measurable reasoning failure hypothesis being investigated."
      />

      <div className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Optional tags"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddTag();
                }
              }}
              placeholder="Add tag (e.g., scholarship, boundary)"
              helperText={`${config.tags.length} / ${EXPERIMENT_LIMITS.maxTags} tags`}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleAddTag}
            disabled={config.tags.length >= EXPERIMENT_LIMITS.maxTags}
            leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Add Tag
          </Button>
        </div>

        {config.tags.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Experiment tags">
            {config.tags.map((tag) => (
              <li
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#252C38] bg-[#171C26] px-2 py-1 font-mono text-xs text-[#CBD5E1]"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                  className="text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
