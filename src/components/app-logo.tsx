import Image from 'next/image';
import { cn } from '@/lib/utils';

export function AppLogo({ className }: { className?: string }) {
  return (
    <Image
      src="/mark.svg?v=2"
      alt="BAR BOSS ONLINE"
      width={96}
      height={96}
      unoptimized
      className={cn('size-24 shrink-0 rounded-xl', className)}
    />
  );
}
