import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '../../utils';
import { Button } from './Button';

export interface CodeBlockProps {
  title?: string;
  language?: string;
  code: string;
  showLineNumbers?: boolean;
  className?: string;
}

export function CodeBlock({
  title,
  language,
  code,
  showLineNumbers = false,
  className,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const lines = code.split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[8px] border border-[#252C38] bg-[#090B10]',
        className,
      )}
    >
      {(title || language) && (
        <div className="flex items-center justify-between gap-3 border-b border-[#252C38] bg-[#11151D] px-4 py-2">
          <div className="flex items-center gap-2 min-w-0">
            {title && (
              <span className="truncate font-mono text-xs font-medium text-[#F1F5F9]">
                {title}
              </span>
            )}
            {title && language && (
              <span className="text-xs text-[#8294AD]" aria-hidden="true">
                ·
              </span>
            )}
            {language && <span className="font-mono text-xs text-[#94A3B8]">{language}</span>}
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleCopy}
            leadingIcon={
              copied ? (
                <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )
            }
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      )}
      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[#E2E8F0]">
        <code>
          {showLineNumbers
            ? lines.map((line, idx) => (
                <span key={`${idx}-${line.length}`} className="flex gap-4">
                  <span className="w-6 shrink-0 select-none text-right text-[#8294AD] tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre">{line}</span>
                </span>
              ))
            : code}
        </code>
      </pre>
    </div>
  );
}
