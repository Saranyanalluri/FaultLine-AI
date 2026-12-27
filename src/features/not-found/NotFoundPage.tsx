import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { Button, EmptyState, PageHeader } from '../../components/ui';
import { NAVIGATION_ITEMS } from '../../app/navigation';

export function NotFoundPage() {
  const location = useLocation();

  return (
    <div className="space-y-6">
      <PageHeader
        sectionLabel="NAVIGATION"
        metadata={<span className="font-mono">{location.pathname}</span>}
        title="Page not found"
        description="The requested route does not correspond to a registered FaultLine AI module."
      />

      <EmptyState
        icon={<Compass className="h-5 w-5" aria-hidden="true" />}
        meta="Route status · 404"
        title="Unknown workspace path"
        description="Return to Command Center or select one of the twelve available modules below."
        action={
          <Link to="/">
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Return to Command Center
            </Button>
          </Link>
        }
      >
        <ul
          role="list"
          className="grid w-full grid-cols-1 gap-2 pt-2 sm:grid-cols-2 lg:grid-cols-3"
        >
          {NAVIGATION_ITEMS.map((item) => (
            <li key={item.id}>
              <Link
                to={item.path}
                className="flex items-center justify-between gap-2 rounded-[6px] border border-[#252C38] bg-[#090B10] px-3 py-2 text-xs text-[#CBD5E1] transition-colors hover:border-[#343E4F] hover:text-[#F1F5F9]"
              >
                <span>{item.label}</span>
                <span className="font-mono text-[#8294AD]">{item.path}</span>
              </Link>
            </li>
          ))}
        </ul>
      </EmptyState>
    </div>
  );
}
