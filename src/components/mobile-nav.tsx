'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Calculator, Camera, ClipboardList, Menu, Package } from 'lucide-react';
import { useSidebar } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';

export function CameraShortcut({ mobile = false }: { mobile?: boolean }) {
  const here = usePathname() === '/dashboard/calculator';
  const link = { href: '/dashboard/calculator?camera=1', replace: here, scroll: !here };
  if (!mobile) return (
    <Button asChild variant="outline" className="h-10">
      <Link {...link}><Camera />Камера</Link>
    </Button>
  );
  return (
    <Link {...link} className="flex flex-col items-center gap-1 font-bold text-primary">
      <span className="relative -mt-2 flex h-10 w-14 items-center justify-center rounded-2xl bg-primary text-zinc-950">
        <Camera size={23} />
      </span>
      Камера
    </Link>
  );
}

export function MobileNav() {
  const path = usePathname();
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [path, setOpenMobile]);
  const item = 'flex min-h-12 flex-col items-center justify-center gap-1 aria-[current=page]:text-primary';
  return <nav aria-label="Основная навигация" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-zinc-800 bg-zinc-950 px-1 pb-[calc(.5rem+env(safe-area-inset-bottom))] pt-2 text-[11px] font-semibold text-zinc-200 md:hidden">
    <Link href="/dashboard" className={item} aria-current={path === '/dashboard' || path.startsWith('/dashboard/sessions') ? 'page' : undefined}>
      <ClipboardList size={20}/>Учёт
    </Link>
    <Link href="/dashboard/calculator" className={item} aria-current={path === '/dashboard/calculator' ? 'page' : undefined}>
      <Calculator size={20}/>Расчёт
    </Link>
    <CameraShortcut mobile/>
    <Link href="/dashboard/products" className={item} aria-current={path.startsWith('/dashboard/products') ? 'page' : undefined}>
      <Package size={20}/>Продукты
    </Link>
    <button type="button" onClick={() => setOpenMobile(true)} className={item} aria-label="Все разделы">
      <Menu size={20}/>Меню
    </button>
  </nav>;
}
