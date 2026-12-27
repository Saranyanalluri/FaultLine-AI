import {
  Bug,
  Database,
  FileCode2,
  FlaskConical,
  GitCompareArrows,
  LayoutDashboard,
  Minimize2,
  Scale,
  Settings,
  ShieldCheck,
  Swords,
  Wrench,
} from 'lucide-react';
import { IconName } from '../../types';

export interface NavIconProps {
  name: IconName;
  className?: string;
}

export function NavIcon({ name, className = 'h-4 w-4' }: NavIconProps) {
  switch (name) {
    case 'layout-dashboard':
      return <LayoutDashboard className={className} aria-hidden="true" />;
    case 'file-code-2':
      return <FileCode2 className={className} aria-hidden="true" />;
    case 'flask-conical':
      return <FlaskConical className={className} aria-hidden="true" />;
    case 'bug':
      return <Bug className={className} aria-hidden="true" />;
    case 'shield-check':
      return <ShieldCheck className={className} aria-hidden="true" />;
    case 'swords':
      return <Swords className={className} aria-hidden="true" />;
    case 'minimize-2':
      return <Minimize2 className={className} aria-hidden="true" />;
    case 'wrench':
      return <Wrench className={className} aria-hidden="true" />;
    case 'git-compare-arrows':
      return <GitCompareArrows className={className} aria-hidden="true" />;
    case 'scale':
      return <Scale className={className} aria-hidden="true" />;
    case 'database':
      return <Database className={className} aria-hidden="true" />;
    case 'settings':
      return <Settings className={className} aria-hidden="true" />;
  }
}
