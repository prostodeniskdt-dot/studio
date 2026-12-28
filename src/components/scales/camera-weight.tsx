'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, Flashlight, ImagePlus, RotateCcw, ScanLine, ZoomIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { centered, createViewfinder, stableDisplay, VIEW } from '@/lib/scales/camera';
import { asGrams, type DisplayUnit } from '@/lib/scales/display';

type Actions = (grams: number, close: () => void) => ReactNode;

type CameraProps = {
  children: Actions;
  subject: string;
  disabled?: boolean;
};

export function CameraWeight(props: CameraProps) {
  const [open, setOpen] = useState(false);
  return <CameraDialog {...props} open={open} onOpenChange={setOpen} showTrigger />;
}

export function CameraDialog({
  children,
  subject,
  disabled,
  open,
  onOpenChange,
  showTrigger,
}: CameraProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showTrigger?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {showTrigger && (
        <DialogTrigger asChild>
          <Button type="button" className="h-11 w-full" disabled={disabled}>
            <Camera />
            Считать камерой
          </Button>
        </DialogTrigger>
      )}
      {open && (
        <DialogContent
          onOpenAutoFocus={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
          }}
          className="max-h-[94dvh] w-[calc(100%-1rem)] max-w-md gap-3 overflow-y-auto rounded-2xl p-4"
        >
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="flex items-center gap-2 pr-7">
              <ScanLine className="size-5" />
              Вес с дисплея
            </DialogTitle>
            <DialogDescription className="break-words">{subject}</DialogDescription>
          </DialogHeader>
          <Scanner close={() => onOpenChange(false)}>{children}</Scanner>
        </DialogContent>
      )}
    </Dialog>
  );
}

function Scanner({ children, close }: { children: Actions; close: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const frame = useRef(centered());
  const drag = useRef<{ x: number; y: number } | null>(null);
  const redraw = useRef<(() => void) | null>(null);
  const [source, setSource] = useState<{ photo?: File }>({});
  const [status, setStatus] = useState('Запускаем камеру…');
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [fixed, setFixed] = useState(false);
  const [text, setText] = useState('');
  const [unit, setUnit] = useState<DisplayUnit | null>('g');
  const [hasImage, setHasImage] = useState(false);
  const grams = asGrams(text, unit);
  const torchTrack = useRef<MediaStreamTrack | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [changingLight, setChangingLight] = useState(false);
  const [lightError, setLightError] = useState('');
  const settingsVersion = useRef(0);

  async function toggleLight() {
    const track = torchTrack.current;
    if (!track || changingLight) return;
    setChangingLight(true);
    setLightError('');
    try {
      const constraints = { torch: !torch } as MediaTrackConstraintSet;
      await track.applyConstraints({ advanced: [constraints] });
      if (torchTrack.current === track) {
        settingsVersion.current++;
        setTorch(!torch);
      }
    } catch {
      if (torchTrack.current === track)
        setLightError('Не удалось переключить фонарик. Попробуйте боковой свет.');
    } finally {
      if (torchTrack.current === track) setChangingLight(false);
    }
  }

  function restart(photo?: File) {
    setText('');
    setError('');
    setFixed(false);
    setTorch(null);
    setChangingLight(false);
    setLightError('');
    setHasImage(false);
    setUnit('g');
    frame.current = centered();
    setZoom(1);
    drag.current = null;
    setStatus(photo ? 'Открываем фото…' : 'Запускаем камеру…');
    setSource({ photo });
  }

  useEffect(() => {
    if (fixed || error) return;
    const player = video.current!,
      preview = canvas.current!;
    let cancelled = false,
      stream: MediaStream | undefined,
      url: string | undefined,
      raf = 0;
    let timer: ReturnType<typeof setTimeout>;
    let stable = stableDisplay();
    let version = settingsVersion.current;
    const stop = () => {
      cancelled = true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      torchTrack.current = null;
      stream?.getTracks().forEach((track) => track.stop());
      player.srcObject = null;
      if (url) URL.revokeObjectURL(url);
      redraw.current = null;
    };
    const fail = (reason: string) => {
      if (cancelled) return;
      stop();
      setError(reason);
    };
    const hide = () => fail('Камера остановлена. Вернитесь к взвешиванию, когда будете готовы.');
    const visibility = () => {
      if (document.hidden) hide();
    };
    function found(value: string) {
      stop();
      setText(value);
      setUnit(value.includes('.') ? null : 'g');
      setFixed(true);
    }
    async function start() {
      const finder = createViewfinder(preview);
      if (source.photo) {
        const image = new Image();
        url = URL.createObjectURL(source.photo);
        image.src = url;
        await image.decode();
        if (cancelled) return;
        frame.current = finder.focusPhoto(image);
        setZoom(frame.current.zoom);
        const draw = () => {
          finder.draw(image, frame.current);
          const { value, hint } = finder.read();
          setStatus(value ? 'На фото · ' + value : hint);
          setText(value ?? '');
          setUnit(value?.includes('.') ? null : 'g');
        };
        redraw.current = draw;
        draw();
        setHasImage(true);
        return;
      }
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        fail('Камера недоступна. Откройте BarBoss по HTTPS или выберите фото.');
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const track = stream.getVideoTracks()[0];
      track?.addEventListener('ended', hide, { once: true });
      const capabilities = track?.getCapabilities?.() as
        | (MediaTrackCapabilities & { torch?: boolean })
        | undefined;
      if (capabilities?.torch && typeof track.applyConstraints === 'function') {
        torchTrack.current = track;
        setTorch(false);
      }
      player.srcObject = stream;
      timer = setTimeout(() => fail('Камера не передаёт изображение. Попробуйте фото.'), 8000);
      await player.play();
      if (cancelled) return;
      const started = performance.now();
      let lastDraw = 0,
        lastRead = 0,
        mediaTime = -1;
      const tick = (now: number) => {
        if (cancelled) return;
        raf = requestAnimationFrame(tick);
        if (player.readyState < 2 || !player.videoWidth || now - lastDraw < 55) return;
        try {
          clearTimeout(timer);
          finder.draw(player, frame.current);
          setHasImage(true);
          lastDraw = now;
          if (now - lastRead < 210 || mediaTime === player.currentTime) return;
          lastRead = now;
          mediaTime = player.currentTime;
          if (version !== settingsVersion.current) {
            version = settingsVersion.current;
            stable = stableDisplay();
          }
          const { value, hint } = finder.read();
          const result = stable(value, now);
          if (result) found(result);
          else
            setStatus(
              value && Number(value) > 0
                ? 'Проверяем · ' + value
                : value
                  ? 'Поставьте предмет на весы'
                  : now - started > 1400
                    ? hint
                    : 'Наведите рамку на цифры'
            );
        } catch {
          fail('Не удалось прочитать кадр. Попробуйте фото.');
        }
      };
      raf = requestAnimationFrame(tick);
    }
    if (!source.photo) {
      window.addEventListener('pagehide', hide);
      document.addEventListener('visibilitychange', visibility);
    }
    void start().catch((e: unknown) => {
      const denied = e instanceof Error && e.name === 'NotAllowedError';
      fail(
        source.photo
          ? 'Не удалось открыть фото. Попробуйте JPEG или PNG.'
          : denied
            ? 'Разрешите камеру в настройках сайта или выберите фото.'
            : 'Не удалось запустить камеру. Закройте другие приложения камеры или выберите фото.'
      );
    });
    return () => {
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', visibility);
      stop();
    };
  }, [source, fixed, error]);

  const photo = !!source.photo;
  return (
    <>
      <video
        ref={video}
        playsInline
        muted
        autoPlay
        className="pointer-events-none absolute h-px w-px opacity-0"
        aria-hidden
      />
      <div
        hidden={!!error || (fixed && !hasImage)}
        className="relative overflow-hidden rounded-xl bg-zinc-950 text-white"
      >
        <canvas
          ref={canvas}
          width={VIEW.width}
          height={VIEW.height}
          aria-label="Дисплей весов"
          className={'block w-full ' + (photo && !fixed ? 'touch-none cursor-move' : '')}
          onPointerDown={(e) => {
            if (!photo || fixed) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY };
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerMove={(e) => {
            if (!drag.current || fixed || !photo) return;
            const factor = VIEW.width / e.currentTarget.getBoundingClientRect().width;
            frame.current.dx += (e.clientX - drag.current.x) * factor;
            frame.current.dy += (e.clientY - drag.current.y) * factor;
            drag.current = { x: e.clientX, y: e.clientY };
            redraw.current?.();
          }}
        />
        <div
          className="pointer-events-none absolute rounded-lg border-2 border-primary shadow-[0_0_0_500px_rgba(0,0,0,0.46)]"
          style={{
            left: (VIEW.x / VIEW.width) * 100 + '%',
            top: (VIEW.y / VIEW.height) * 100 + '%',
            width: (VIEW.w / VIEW.width) * 100 + '%',
            height: (VIEW.h / VIEW.height) * 100 + '%',
          }}
        />
        <p className="pointer-events-none absolute inset-x-0 bottom-[6%] text-center text-sm font-medium">
          <span className="inline-block max-w-[96%] rounded-2xl bg-black/80 px-3 py-1 leading-tight text-white">
            {fixed ? 'Сверьте с дисплеем' : status}
          </span>
        </p>
      </div>
      {!fixed ? (
        <>
          {error ? (
            <p role="alert" className="rounded-xl bg-muted p-3 text-sm">
              {error}
            </p>
          ) : (
            <>
              <label className="flex items-center gap-3">
                <ZoomIn className="size-5" />
                <input
                  type="range"
                  min="1"
                  max={photo ? 16 : 4}
                  step="0.05"
                  className="h-8 w-full accent-amber-400"
                  aria-label="Увеличение"
                  value={zoom}
                  onChange={(e) => {
                    const z = Number(e.target.value);
                    const f = frame.current;
                    f.dx *= z / f.zoom;
                    f.dy *= z / f.zoom;
                    f.zoom = z;
                    settingsVersion.current++;
                    setZoom(z);
                    redraw.current?.();
                  }}
                />
                <span className="min-w-10 text-right text-sm tabular-nums">{zoom.toFixed(1)}×</span>
              </label>
              {!photo && torch !== null && (
                <Button
                  type="button"
                  variant={torch ? 'default' : 'outline'}
                  aria-pressed={torch}
                  disabled={changingLight}
                  onClick={toggleLight}
                  className="h-11"
                >
                  <Flashlight />
                  {torch ? 'Выключить фонарик' : 'Включить фонарик'}
                </Button>
              )}
              {lightError && (
                <p role="status" className="text-sm">
                  {lightError}
                </p>
              )}
              <p className="text-sm">
                {photo ? 'Перетащите фото в рамку.' : 'Держите телефон ровно.'} В рамке должны быть все цифры.
                Выберите на весах граммы или oz.
              </p>
            </>
          )}
          {photo && !!text && !error && (
            <Button type="button" className="h-11" onClick={() => setFixed(true)}>
              Проверить показание {text}
            </Button>
          )}
          <input
            type="file"
            accept="image/*"
            ref={files}
            hidden
            aria-label="Фото дисплея"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) restart(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 grow"
              onClick={() => files.current?.click()}
            >
              <ImagePlus />
              Выбрать фото
            </Button>
            {(error || photo) && (
              <Button type="button" variant="outline" className="h-11 grow" onClick={() => restart()}>
                <Camera />
                Камера
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="h-11 grow"
              onClick={() => {
                setText('');
                setUnit('g');
                setFixed(true);
              }}
            >
              Ввести вручную
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Изображение обрабатывается на устройстве и не отправляется на сервер.
          </p>
        </>
      ) : (
        <>
          <div className="space-y-2">
            <label className="text-sm font-semibold">Показание и единица на весах</label>
            <div className="flex gap-2">
              <Input
                aria-label="Показание дисплея"
                inputMode="decimal"
                autoComplete="off"
                maxLength={7}
                className="h-12 min-w-0 text-2xl font-bold tabular-nums"
                value={text}
                placeholder="0"
                onChange={(e) => {
                  const next = e.target.value;
                  if (unit === 'g' && /[.,]/.test(next) && !/[.,]/.test(text)) setUnit(null);
                  setText(next);
                }}
              />
              {(['g', 'oz'] as const).map((u) => (
                <Button
                  key={u}
                  type="button"
                  aria-pressed={unit === u}
                  variant={unit === u ? 'default' : 'outline'}
                  className="h-12 w-16 shrink-0"
                  onClick={() => setUnit(u)}
                >
                  {u === 'g' ? 'г' : 'oz'}
                </Button>
              ))}
            </div>
            {!unit ? (
              <p role="status" className="text-sm">
                Укажите единицу. Для унций выберите oz.
              </p>
            ) : grams === null ? (
              <p className="text-sm">Введите вес от 1 до 5000 г.</p>
            ) : (
              <p className="text-sm">
                {unit === 'oz' || Number(text.replace(',', '.')) !== grams
                  ? 'После округления — ' + grams + ' г. '
                  : ''}
                Если цифры не совпали, исправьте их выше.
              </p>
            )}
          </div>
          {grams !== null && children(grams, close)}
          <Button type="button" variant="outline" className="h-11" onClick={() => restart(source.photo)}>
            <RotateCcw />
            {photo ? 'Вернуться к фото' : 'Сканировать снова'}
          </Button>
        </>
      )}
    </>
  );
}
