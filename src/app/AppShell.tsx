import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import {
  Footer,
  GlobalSearchDialog,
  Sidebar,
  SidebarContent,
  SystemInfoDialog,
  TopHeader,
} from '../components/layout';
import { AlertTriangle } from 'lucide-react';
import { Button, BrandMark, Drawer, LoadingState } from '../components/ui';
import { DEMO_BANNER_TEXT } from '../fixtures';
import { useAppState } from '../state';
import { WorkspaceMode } from '../types';
import { findNavigationItemByPath } from './navigation';

export function AppShell() {
  const location = useLocation();
  const { preferences, toggleSidebar, workspaceMode, exitDemoMode } = useAppState();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [systemInfoOpen, setSystemInfoOpen] = useState(false);

  const currentItem = findNavigationItemByPath(location.pathname);
  const isNotFound = !currentItem;

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const title = isNotFound
      ? 'Page not found — FaultLine AI'
      : currentItem.path === '/'
        ? 'FaultLine AI — GenAI Reliability Laboratory'
        : `${currentItem.label} — FaultLine AI`;
    document.title = title;
  }, [currentItem, isNotFound]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  return (
    <div className="flex min-h-screen w-full bg-[#090B10] text-[#F1F5F9]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Sidebar collapsed={preferences.sidebarCollapsed} />

      <Drawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="FaultLine AI"
        side="left"
      >
        <div className="flex items-center gap-3 border-b border-[#252C38] px-4 py-3">
          <BrandMark size={24} />
          <p className="text-xs text-[#94A3B8]">GenAI Reliability Laboratory</p>
        </div>
        <SidebarContent
          collapsed={false}
          showBrandHeader={false}
          onNavigate={() => setMobileMenuOpen(false)}
        />
      </Drawer>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader
          currentItem={currentItem}
          isNotFound={isNotFound}
          onToggleDesktopSidebar={toggleSidebar}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenSystemInfo={() => setSystemInfoOpen(true)}
        />

        {workspaceMode === WorkspaceMode.DEMO_FIXTURES && (
          <div
            role="region"
            aria-label="Demonstration mode notice"
            className="border-b border-[#4D3B18] bg-[#1D180F] px-4 py-2.5 sm:px-6"
          >
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 text-xs sm:text-sm font-medium text-[#FBBF24]">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{DEMO_BANNER_TEXT}</span>
              </div>
              <Button variant="secondary" size="sm" onClick={exitDemoMode}>
                Exit demo mode
              </Button>
            </div>
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 sm:py-7">
          <div className="mx-auto w-full max-w-[1440px]">
            <Suspense
              fallback={<LoadingState label="Loading module" description="Loading the selected workspace." />}
            >
              <Outlet />
            </Suspense>
          </div>
        </main>

        <Footer />
      </div>

      <GlobalSearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
      <SystemInfoDialog open={systemInfoOpen} onClose={() => setSystemInfoOpen(false)} />
    </div>
  );
}
