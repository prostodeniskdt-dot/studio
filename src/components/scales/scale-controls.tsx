'use client';

import { useState, useRef, useLayoutEffect, useEffect } from 'react';
import { Bluetooth, Check, Loader2, Radio, Scale, Smartphone } from 'lucide-react';
import { CameraWeight } from './camera-weight';
import { useScale } from '@/contexts/scale-context';
import { useAuthSession, canMutateWorkspace } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogHeader, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';

const searches = [
  ['filtered', 'Найти по названию ES-SNG01'],
  ['manufacturer', 'Найти по метке RENPHO'],
  ['service', 'Найти по сервису весов'],
] as const;

export function ScaleControls({ setup = false }: { setup?: boolean }) {
  const scale = useScale();
  const { user } = useAuthSession();
  const [code, setCode] = useState('');
  const { reading, mode, supported, sharing, used, message, available, accountStation, setScanning } = scale;
  useEffect(() => {
    setScanning(true);
    return () => setScanning(false);
  }, [setScanning]);
  const relayId = accountStation ?? sharing?.id;
  const stationLabel = relayId ? 'Мои весы · ' + relayId.slice(0, 4).toUpperCase() : null;
  const connected = mode === 'direct' || mode === 'remote';
  const hint = !reading ? mode === 'remote' ? 'Ждём стабильный вес' : 'Поставьте груз на весы'
    : !reading.stable ? 'Взвешивание…' : reading.grams < 0 ? 'Проверьте тару'
    : reading.grams === 0 ? 'Готовы к взвешиванию' : used ? 'Принято · снимите груз'
    : 'Вес стабилен';
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl bg-zinc-950 p-4 text-white">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2 font-semibold">
            {mode === 'remote' ? <Radio className="size-4 text-primary"/> : <Bluetooth className="size-4 text-primary"/>}
            RENPHO Calibra 1
          </span>
          <span className="text-xs text-zinc-400">{stationLabel ?? (mode === 'remote' ? 'По коду' : 'ES-SNG01')}</span>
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
        {available.length > 0 && <div className="space-y-2">
          <p className="text-sm font-semibold">Выберите весы в своём аккаунте</p>
          {available.map(({ id }) =>
            <Button className="h-11 w-full" key={id} onClick={() => scale.join({ id })} type="button">
              <Radio/>Мои весы · {id.slice(0, 4).toUpperCase()}
            </Button>)}
        </div>}
        {supported ? <>
          <Button type="button" className="h-11 w-full" variant={available.length ? 'outline' : 'default'} onClick={() => scale.connect()}>
            <Bluetooth/>Подключить по Bluetooth
          </Button>
          {scale.showSearchOptions && <div className="space-y-2">
            {searches.map(([picker, label]) => picker !== scale.defaultPicker &&
              <Button key={picker} type="button" className="h-11 w-full" variant="outline"
                onClick={() => scale.connect(picker)}>{label}</Button>)}
            <Button type="button" className="h-10 w-full" variant="ghost"
              onClick={() => scale.connect('all')}>Показать все устройства</Button>
          </div>}
          <p className="text-sm text-muted-foreground">{scale.showSearchOptions
            ? 'Поднесите телефон к включённым весам. Выбирайте только свои ES-SNG01. Если видны одни коды, не выбирайте наугад.'
            : 'Закройте RENPHO Health, включите весы и выберите ES-SNG01.'}
            {canMutateWorkspace(user) && ' Вес будет виден на ваших устройствах в этом баре.'}</p>
        </> : canMutateWorkspace(user) ? !available.length && <div className="space-y-2 text-sm">
          <p className="flex items-center gap-2 font-semibold"><Radio className="size-4"/>Ищем весы в вашем аккаунте</p>
          <p className="text-muted-foreground">Откройте BarBoss в Chrome на компьютере или Android под тем же аккаунтом. Нажмите «Весы», подключите RENPHO и оставьте вкладку открытой. Здесь вес появится автоматически.</p>
        </div> : <p className="text-sm">Этот браузер не поддерживает Bluetooth.</p>}
        {canMutateWorkspace(user) && <details className="border-t pt-3 text-sm">
          <summary className="cursor-pointer font-medium">Ввести код сотрудника</summary>
          <p className="mt-2 text-muted-foreground">Попросите сотрудника этого бара нажать «Код для команды» на устройстве с весами.</p>
          <div className="mt-2 flex gap-2">
            <Input aria-label="Код весов" className="h-11 min-w-0 text-base tracking-widest" placeholder="6 цифр" inputMode="numeric"
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}/>
            <Button type="button" className="h-11" disabled={code.length !== 6} onClick={() => scale.join({ code })}>Принять код</Button>
          </div>
        </details>}
        {!supported && <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer font-medium text-foreground">Если рядом только iPhone</summary>
          <p className="mt-2">Safari и приложение с домашнего экрана не поддерживают прямое соединение с весами. Можно ввести вес вручную.</p>
        </details>}
      </>}
      {connected && setup && !sharing && <p className="text-sm text-muted-foreground">
        {accountStation && 'Весы подключились через ваш аккаунт. '}Закройте окно и откройте калькулятор или инвентаризацию. Между замерами дождитесь нуля.
      </p>}
      {sharing && <div className="space-y-3">
        <p className="text-sm"><Smartphone className="mr-1 inline size-4"/>На телефоне откройте BarBoss под тем же аккаунтом. Оставьте эту вкладку открытой и экран включённым.</p>
        {sharing.code ? <div className="rounded-xl bg-primary/10 p-3 text-center">
          <p className="text-sm">Код для сотрудников этого бара</p>
          <p className="text-3xl font-bold tracking-widest tabular-nums" aria-label="Код передачи">{sharing.code}</p>
        </div> : <Button type="button" variant="outline" className="w-full" disabled={scale.busy} onClick={scale.invite}>Код для команды</Button>}
      </div>}
      {mode === 'direct' && canMutateWorkspace(user) && <Button variant="outline" type="button" className="h-10 w-full"
        disabled={scale.busy} onClick={scale.share}><Radio/>{sharing ? 'Оставить только здесь' : 'Передать на телефон'}</Button>}
      {mode !== 'off' && <Button type="button" className="w-full" variant="ghost" disabled={scale.busy} onClick={() => scale.disconnect()}>
        {mode === 'connecting' ? <><Loader2 className="animate-spin"/>Отменить</> : 'Отключить весы'}
      </Button>}
    </div>
  );
}

export function ScaleButton({ compact = false, mobile = false }: { compact?: boolean; mobile?: boolean }) {
  const { reading, mode, available } = useScale();
  const label = reading ? reading.grams + ' г' : mode === 'connecting' ? 'Поиск…' :
    mode !== 'off' ? 'RENPHO' : available.length > 1 ? 'Выбрать весы' : compact ? 'Подключить весы' : 'Весы';
  return <Dialog>
    <DialogTrigger asChild>
      {mobile ? <button type="button" aria-label="Весы" className="flex flex-col items-center gap-1 font-bold text-primary">
        <span className="relative -mt-2 flex h-10 w-14 items-center justify-center rounded-2xl bg-primary text-zinc-950">
          <Scale size={23}/>{(mode === 'direct' || mode === 'remote') && <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-zinc-950 bg-green-400"/>}
        </span>
        <span className="tabular-nums">{label}</span>
      </button> : <Button type="button" variant="outline" className="h-10 tabular-nums" aria-label={compact ? 'Подключить весы' : 'Весы'}>
        <Scale/>{label}
        {mode !== 'off' && <span className="size-2 rounded-full bg-primary"/>}
      </Button>}
    </DialogTrigger>
    <DialogContent onOpenAutoFocus={event => event.preventDefault()} className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl p-5">
      <DialogHeader className="text-left">
        <DialogTitle>Весы</DialogTitle>
        <DialogDescription>{mode === 'remote' ? 'Показания с другого устройства' : 'Оставьте BarBoss открытым во время взвешивания.'}</DialogDescription>
      </DialogHeader>
      {!compact && <CameraWeight wide/>}
      <ScaleControls setup/>
    </DialogContent>
  </Dialog>;
}

export function CalculatorScale({ onWeight, disabled }: { onWeight: (g: number) => void; disabled: boolean }) {
  const { mode, ready, take, used, reading, message } = useScale();
  // A remote claim may finish after a product switch. Only update the
  // mounted calculator for this product and use its latest bottle profile.
  const apply = useRef<typeof onWeight | null>(null);
  useLayoutEffect(() => {
    apply.current = disabled ? null : onWeight;
    return () => { apply.current = null; };
  }, [disabled, onWeight]);
  return <div className="flex flex-wrap items-center gap-2">
    <ScaleButton compact={mode === 'off'}/>
    {mode !== 'off' && <Button type="button" disabled={disabled || !ready} className="h-10"
      onClick={async () => { if (ready && await take(ready)) apply.current?.(ready.grams); }}>
      <Check/>{used ? 'Вес принят' : 'Взять вес'}
    </Button>}
    {message && <span role="alert" className="text-sm text-destructive">{message}</span>}
    {reading && <span className="text-xs text-muted-foreground">{used ? 'Снимите груз и дождитесь нуля' :
      !reading.stable ? 'Взвешивание…' : ready ? 'Вес стабилен' : ''}</span>}
  </div>;
}
