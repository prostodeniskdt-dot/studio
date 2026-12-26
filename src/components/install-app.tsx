'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Download, Share, SquarePlus, EllipsisVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type InstallPrompt = Event & { prompt(): Promise<void> };
const InstallContext = createContext<null | (() => void)>(null);

export function InstallProvider({ children }: { children: ReactNode }) {
  const [installed, setInstalled] = useState(true);
  const [apple, setApple] = useState(false);
  const [guide, setGuide] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    const display = window.matchMedia('(display-mode: standalone)');
    const detect = () => setInstalled(display.matches || !!(navigator as Navigator & { standalone?: boolean }).standalone);
    detect();
    setApple(/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    const capture = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const installedApp = () => {
      setPrompt(null);
      setInstalled(true);
      setGuide(false);
    };
    window.addEventListener('beforeinstallprompt', capture);
    window.addEventListener('appinstalled', installedApp);
    display.addEventListener('change', detect);
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
        .catch(() => console.warn('Офлайн-страница BarBoss недоступна.'));
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', capture);
      window.removeEventListener('appinstalled', installedApp);
      display.removeEventListener('change', detect);
    };
  }, []);

  function install() {
    if (!prompt) return setGuide(true);
    setPrompt(null);
    void prompt.prompt().catch(() => setGuide(true));
  }

  return <InstallContext.Provider value={installed ? null : install}>
    {children}
    <Dialog open={guide} onOpenChange={setGuide}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-2xl p-5">
        <DialogHeader className="text-left">
          <DialogTitle>Установить BarBoss</DialogTitle>
          <DialogDescription>Бесплатно, прямо из браузера.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-4 text-sm">
          <li className="flex items-center gap-3">
            <span className="rounded-xl bg-zinc-950 p-2 text-primary">
              {apple ? <Share/> : <EllipsisVertical/>}
            </span>
            {apple ? 'Откройте сайт в Safari и нажмите «Поделиться».' : 'Откройте меню браузера в Chrome или Edge.'}
          </li>
          <li className="flex items-center gap-3">
            <span className="rounded-xl bg-zinc-950 p-2 text-primary"><SquarePlus/></span>
            {apple ? 'Выберите «На экран Домой». Если есть переключатель «Открывать как веб-приложение», включите его и нажмите «Добавить».' :
              'Выберите «Установить приложение» или «Добавить на главный экран» и подтвердите установку.'}
          </li>
        </ol>
        <p className="text-xs text-muted-foreground">Откройте BarBoss с новой иконки. Если потребуется, войдите в свой аккаунт. Для загрузки данных нужен интернет.</p>
        <Button onClick={() => setGuide(false)}>Понятно</Button>
      </DialogContent>
    </Dialog>
  </InstallContext.Provider>;
}

export function InstallApp({ compact = false }: { compact?: boolean }) {
  const install = useContext(InstallContext);
  if (!install) return null;
  return <Button type="button" onClick={install} aria-label="Установить BarBoss" variant="outline" className="h-10 rounded-full">
    <Download/>{compact ? 'Установить' : 'Установить BarBoss'}
  </Button>;
}
