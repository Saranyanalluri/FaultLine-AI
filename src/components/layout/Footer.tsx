import { useAppState } from '../../state';
import { WORKSPACE_MODE_LABEL } from '../../utils';

export function Footer() {
  const { workspaceMode } = useAppState();
  return (
    <footer className="border-t border-[#252C38] bg-[#090B10] px-4 py-3 sm:px-6">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-[#CBD5E1]">FaultLine AI</span>
          <span aria-hidden="true">·</span>
          <span>GenAI Reliability Laboratory</span>
        </div>
        <span>{WORKSPACE_MODE_LABEL[workspaceMode]}</span>
      </div>
    </footer>
  );
}
