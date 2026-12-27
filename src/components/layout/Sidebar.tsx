import { KeyboardEvent, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { NAVIGATION_GROUPS } from '../../app/navigation';
import { cn } from '../../utils';
import { BrandMark, NavIcon, Tooltip } from '../ui';

export interface SidebarContentProps {
  collapsed?: boolean;
  onNavigate?: () => void;
  showBrandHeader?: boolean;
}

export function SidebarContent({
  collapsed = false,
  onNavigate,
  showBrandHeader = true,
}: SidebarContentProps) {
  const navRef = useRef<HTMLElement | null>(null);

  const handleNavKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') {
      return;
    }

    const links = Array.from(
      navRef.current?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [],
    );
    if (links.length === 0) {
      return;
    }

    const currentIndex = links.findIndex((link) => link === document.activeElement);
    if (currentIndex === -1) {
      return;
    }

    let nextIndex = currentIndex;
    if (event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % links.length;
    } else if (event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + links.length) % links.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = links.length - 1;
    }

    event.preventDefault();
    links[nextIndex]?.focus();
  };

  return (
    <div className="flex h-full flex-col bg-[#11151D]">
      {showBrandHeader && (
        <div
          className={cn(
            'flex h-14 items-center border-b border-[#252C38] shrink-0',
            collapsed ? 'justify-center px-2' : 'gap-3 px-4',
          )}
        >
          <BrandMark size={28} />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <p className="truncate font-display text-sm font-semibold text-[#F1F5F9] tracking-tight">
                FaultLine AI
              </p>
              <p className="truncate text-[11px] text-[#94A3B8]">
                GenAI Reliability Laboratory
              </p>
            </div>
          )}
        </div>
      )}

      <nav
        ref={navRef}
        aria-label="Primary navigation"
        onKeyDown={handleNavKeyDown}
        className={cn('flex-1 overflow-y-auto py-4', collapsed ? 'px-2 space-y-4' : 'px-3 space-y-5')}
      >
        {NAVIGATION_GROUPS.map((group) => (
          <div key={group.id} className="space-y-1">
            {collapsed ? (
              <div
                className="mx-auto my-2 h-px w-6 bg-[#252C38]"
                aria-hidden="true"
              />
            ) : (
              <h2 className="px-2.5 pb-1 text-[11px] font-medium tracking-wider text-[#8294AD]">
                {group.label}
              </h2>
            )}
            <ul className="space-y-0.5" role="list">
              {group.items.map((item) => {
                const linkElement = (
                  <NavLink
                    to={item.path}
                    end={item.path === '/'}
                    onClick={onNavigate}
                    aria-label={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'group flex items-center rounded-[6px] border text-sm font-medium transition-colors duration-150 whitespace-nowrap',
                        collapsed ? 'h-9 w-9 justify-center mx-auto' : 'h-9 gap-2.5 px-2.5',
                        isActive
                          ? 'bg-[#171C26] border-[#343E4F] text-[#F1F5F9]'
                          : 'border-transparent text-[#94A3B8] hover:bg-[#171C26]/70 hover:text-[#F1F5F9]',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <NavIcon
                          name={item.icon}
                          className={cn(
                            'h-4 w-4 shrink-0',
                            isActive ? 'text-[#8B5CF6]' : 'text-[#94A3B8] group-hover:text-[#F1F5F9]',
                          )}
                        />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </>
                    )}
                  </NavLink>
                );

                return (
                  <li key={item.id} className={collapsed ? 'flex justify-center' : undefined}>
                    {collapsed ? (
                      <Tooltip content={item.label} side="right">
                        {linkElement}
                      </Tooltip>
                    ) : (
                      linkElement
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="border-t border-[#252C38] px-4 py-3 text-[11px] text-[#8294AD]">
          GHCI 2027 Research Workspace
        </div>
      )}
    </div>
  );
}

export interface SidebarProps {
  collapsed: boolean;
}

export function Sidebar({ collapsed }: SidebarProps) {
  return (
    <aside
      aria-label="Laboratory navigation sidebar"
      className={cn(
        'hidden lg:block shrink-0 border-r border-[#252C38] bg-[#11151D] sticky top-0 h-screen',
        collapsed ? 'w-[68px]' : 'w-[256px]',
      )}
    >
      <SidebarContent collapsed={collapsed} />
    </aside>
  );
}
