'use client';

import { useState, useRef, useLayoutEffect } from 'react';
import { Bluetooth, Check, Loader2, Radio, Scale, Smartphone } from 'lucide-react';
import { useScale } from '@/contexts/scale-context';
import { useAuthSession, canMutateWorkspace } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogHeader, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';

export function ScaleControls({ setup = false }: { setup?: boolean }) {
  const scale = useScale();
  const { user } = useAuthSession();
  const [code, setCode] = useState('');
  const { reading, mode, supported, sharing, used, message } = scale;
  const connected = mode === 'direct' || mode === 'remote';
  const hint = !reading ? mode === 'remote' ? 'Ждём стабильный вес' : 'Поставьте груз на весы'
    : !reading.stable ? 'Взвешивание…' : reading.grams < 0 ? 'Проверьте тару'
    : reading.grams === 0 ? 'Готовы к взвешиванию' : used ? 'Принято · снимите груз'
    : sharing ? 'Передача в BarBoss' : 'Вес стабилен';
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl bg-zinc-950 p-4 text-white">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2 font-semibold">
            {mode === 'remote' ? <Radio className="size-4 text-primary"/> : <Bluetooth className="size-4 text-primary"/>}
            RENPHO Calibra 1
          </span>
          <span className="text-xs text-zinc-400">{mode === 'remote' ? 'По коду' : 'ES-SNG01'}</span>
        </div>
        <div className="my-4 text-center text-5xl font-bold tabular-nums text-primary">
          {reading ? reading.grams : '—'} <span className="text-2xl">г</span>
        </div>
        <div aria-hidden className="mb-3 h-2 opacity-60 [background:repeating-linear-gradient(90deg,#fbbf24_0_1px,transparent_1px_10px)]"/>
        <div role="status" className="text-center text-sm text-zinc-200">
          {connected ? hint : mode === 'connecting' ? 'Подключение…' : 'Весы не подключены'}
        </div>
      </div>
      {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      {mode === 'off' && <>
        {supported ? <>
          <Button type="button" className="h-11 w-full" onClick={scale.connect}><Bluetooth/>Подключить по Bluetooth</Button>
          <p className="text-sm text-muted-foreground">Включите весы, закройте приложение RENPHO и выберите ES-SNG01 в списке устройств.</p>
        </> : <p className="text-sm text-muted-foreground">
          В этом браузере Bluetooth недоступен. Подключитесь по коду или введите вес вручную.
        </p>}
        {canMutateWorkspace(user) && <div className="space-y-2 border-t pt-3">
          <p className="flex items-center gap-2 font-semibold text-sm"><Smartphone className="size-4"/>Весы на другом устройстве</p>
          <p className="text-sm text-muted-foreground">Откройте «Весы» в том же баре на Android или компьютере с Chrome. Подключите Bluetooth и нажмите «Передать на телефон».</p>
          <div className="flex gap-2">
            <Input aria-label="Код весов" className="h-11 min-w-0 text-base tracking-widest" placeholder="6 цифр" inputMode="numeric"
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}/>
            <Button type="button" className="h-11" variant={supported ? 'outline' : 'default'}
              disabled={code.length !== 6} onClick={() => scale.join(code)}>Принять код</Button>
          </div>
        </div>}
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer font-medium text-foreground">Если рядом только iPhone</summary>
          <p className="mt-2">Можно попробовать открыть BarBoss в браузере с Web Bluetooth для iOS, например Bluefy. Это экспериментальный вариант. Если кнопки Bluetooth нет, используйте код или ручной ввод.</p>
        </details>
      </>}
      {connected && setup && !sharing && <p className="text-sm text-muted-foreground">
        Закройте окно и перейдите в калькулятор или открытую инвентаризацию. Перед каждым новым замером дождитесь нуля.
      </p>}
      {sharing && <div className="space-y-2 rounded-xl bg-primary/10 p-4 text-center">
        <p className="text-sm">Код для сотрудников этого бара</p>
        <p className="text-3xl font-bold tracking-widest tabular-nums" aria-label="Код передачи">{sharing.code}</p>
        <p className="text-xs">Оставьте вкладку открытой и экран включённым. На телефоне откройте «Весы» и введите код.</p>
      </div>}
      {mode === 'direct' && canMutateWorkspace(user) && <Button variant="outline" type="button" className="h-10 w-full"
        disabled={scale.busy} onClick={scale.share}><Radio/>{sharing ? 'Остановить передачу' : 'Передать на телефон'}</Button>}
      {mode !== 'off' && <Button type="button" className="w-full" variant="ghost" disabled={scale.busy} onClick={() => scale.disconnect()}>
        {mode === 'connecting' ? <><Loader2 className="animate-spin"/>Отменить</> : 'Отключить весы'}
      </Button>}
    </div>
  );
}

export function ScaleButton({ compact = false }: { compact?: boolean }) {
  const { reading, mode, sharing } = useScale();
  return <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" className="h-10 tabular-nums" aria-label={compact ? 'Подключить весы' : 'Весы'}>
        <Scale/>{sharing ? 'Передача' : reading ? reading.grams + ' г' : compact ? 'Подключить весы' : 'Весы'}
        {mode !== 'off' && <span className="size-2 rounded-full bg-primary"/>}
      </Button>
    </DialogTrigger>
    <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl p-5">
      <DialogHeader className="text-left">
        <DialogTitle>Весы</DialogTitle>
        <DialogDescription>Подключение действует в этой вкладке.</DialogDescription>
      </DialogHeader>
      <ScaleControls setup/>
    </DialogContent>
  </Dialog>;
}

export function CalculatorScale({ onWeight, disabled }: { onWeight: (g: number) => void; disabled: boolean }) {
  const { mode, ready, take, used, reading, sharing, message } = useScale();
  // A remote claim may finish after a product switch. Only update the
  // mounted calculator for this product and use its latest bottle profile.
  const apply = useRef<typeof onWeight | null>(null);
  useLayoutEffect(() => {
    apply.current = disabled ? null : onWeight;
    return () => { apply.current = null; };
  }, [disabled, onWeight]);
  return <div className="flex flex-wrap items-center gap-2">
    <ScaleButton compact={mode === 'off'}/>
    {mode !== 'off' && !sharing && <Button type="button" disabled={disabled || !ready} className="h-10"
      onClick={async () => { if (ready && await take(ready)) apply.current?.(ready.grams); }}>
      <Check/>{used ? 'Вес принят' : 'Взять вес'}
    </Button>}
    {message && <span role="alert" className="text-sm text-destructive">{message}</span>}
    {reading && <span className="text-xs text-muted-foreground">{used ? 'Снимите груз и дождитесь нуля' :
      !reading.stable ? 'Взвешивание…' : ready ? 'Вес стабилен' : ''}</span>}
  </div>;
}
