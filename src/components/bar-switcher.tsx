'use client';
import { useAuthSession } from '@/contexts/auth-context';
import { rememberBar } from '@/lib/workspace-fetch';
import { useToast } from '@/hooks/use-toast';
import { Store, ChevronDown } from 'lucide-react';

const roles = { owner: 'Владелец', viewer: 'Просмотр', staff: 'Сотрудник' };

export function BarSwitcher() {
  const { user } = useAuthSession();
  const { toast } = useToast();
  if (!user?.bars || user.bars.length < 2) return null;
  const current = user.bars.find(b => b.barId === user.workingBarId);
  return <label className="relative flex h-10 min-w-0 items-center gap-2 rounded-lg border px-2 text-sm">
    <Store className="size-4 shrink-0"/>
    <span className="max-w-52 truncate">{current?.name} · {current?.owner}</span>
    <ChevronDown className="size-4 shrink-0"/>
    <select aria-label="Выбрать заведение" value={current?.barId} className="absolute inset-0 w-full cursor-pointer opacity-0"
      onChange={event => {
        if (!rememberBar(event.target.value)) {
          toast({ title: 'Для переключения разрешите хранение данных сайта', variant: 'destructive' });
          return;
        }
        window.location.assign('/dashboard');
      }}>
      {user.bars.map(b => <option key={b.barId} value={b.barId}>{b.name} · {b.owner} · {roles[b.access]}</option>)}
    </select>
  </label>;
}
