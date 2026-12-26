import { Martini } from 'lucide-react';
import { cn } from '@/lib/utils';

export function AppLogo({ className }: { className?: string }) {
  return <div className={cn('inline-flex items-center gap-2 text-xl font-extrabold tracking-tight', className)}>
    <Martini className="h-6 w-6" aria-hidden="true" />BarBoss
  </div>;
}
