import { ChevronRight, Info, Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { NavigationItem } from '../../types';
import { useAppState } from '../../state';
import { WORKSPACE_MODE_LABEL } from '../../utils';
import { BackendConnectionIndicator, IconButton } from '../ui';

export interface TopHeaderProps {
  currentItem: NavigationItem | undefined;
  isNotFound: boolean;
  onToggleDesktopSidebar: () => void;
  onOpenMobileMenu: () => void;
  onOpenSearch: () => void;
  onOpenSystemInfo: () => void;
}

export function TopHeader({
  currentItem,
  isNotFound,
  onToggleDesktopSidebar,
  onOpenMobileMenu,
  onOpenSearch,
  onOpenSystemInfo,
}: TopHeaderProps) {
  const { preferences, backendStatus, workspaceMode } = useAppState();
  const modeLabel = WORKSPACE_MODE_LABEL[workspaceMode];

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-[#252C38] bg-[#090B10]/95 px-4 sm:px-6 shrink-0">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <IconButton
          label="Open navigation menu"
          size="sm"
          className="lg:hidden"
          icon={<Menu className="h-4 w-4" aria-hidden="true" />}
          onClick={onOpenMobileMenu}
        />

        <IconButton
          label={preferences.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          size="sm"
          className="hidden lg:inline-flex"
          aria-expanded={!preferences.sidebarCollapsed}
          icon={
            preferences.sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )
          }
          onClick={onToggleDesktopSidebar}
        />

        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex items-center gap-1.5 text-sm min-w-0">
            <li className="hidden sm:flex items-center">
              <Link
                to="/"
                className="text-[#94A3B8] hover:text-[#F1F5F9] transition-colors whitespace-nowrap shrink-0"
              >
                FaultLine AI
              </Link>
            </li>
            <li className="hidden sm:flex items-center text-[#8294AD]" aria-hidden="true">
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
            </li>
            {currentItem && !isNotFound && (
              <>
                <li className="hidden md:flex items-center text-[#94A3B8] whitespace-nowrap shrink-0 text-xs">
                  {currentItem.groupLabel}
                </li>
                <li className="hidden md:flex items-center text-[#8294AD]" aria-hidden="true">
                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                </li>
              </>
            )}
            <li className="truncate font-medium text-[#F1F5F9]" aria-current="page">
              {isNotFound ? 'Page not found' : currentItem?.label ?? 'Command Center'}
            </li>
          </ol>
        </nav>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search modules and pages"
          className="inline-flex h-8 items-center gap-2 rounded-[6px] border border-[#252C38] bg-[#11151D] px-2.5 text-xs text-[#94A3B8] transition-colors hover:border-[#343E4F] hover:text-[#F1F5F9] cursor-pointer whitespace-nowrap shrink-0"
        >
          <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Search modules</span>
          <kbd className="hidden lg:inline-flex items-center rounded-[4px] border border-[#252C38] bg-[#171C26] px-1.5 py-0.5 font-mono text-[10px] text-[#94A3B8]">
            Ctrl+K
          </kbd>
        </button>

        <BackendConnectionIndicator status={backendStatus} compact />

        <span
          className={
            workspaceMode === 'DEMO_FIXTURES'
              ? 'hidden xl:inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[#4D3B18] bg-[#1D180F] px-2.5 text-xs font-medium text-[#FBBF24] whitespace-nowrap shrink-0'
              : 'hidden xl:inline-flex h-8 items-center rounded-[6px] border border-[#252C38] bg-[#11151D] px-2.5 text-xs font-medium text-[#CBD5E1] whitespace-nowrap shrink-0'
          }
          title="Current workspace operating mode"
        >
          {modeLabel}
        </span>

        <IconButton
          label="System information"
          variant="subtle"
          size="sm"
          icon={<Info className="h-4 w-4" aria-hidden="true" />}
          onClick={onOpenSystemInfo}
        />
      </div>
    </header>
  );
}
