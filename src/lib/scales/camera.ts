import { findDisplay, inspectDisplay } from './display';

// The same rectangle is used for the viewfinder and for local recognition.
export const VIEW = { width: 720, height: 480, x: 60, y: 140, w: 600, h: 200 };
export type Framing = { zoom: number; dx: number; dy: number };
export const centered = (): Framing => ({ zoom: 1, dx: 0, dy: 0 });

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  return ctx;
}

export function createViewfinder(canvas: HTMLCanvasElement) {
  const view = canvas.getContext('2d');
  if (!view) throw new Error('Canvas unavailable');
  const crop = surface(390, 130);
  const { width, height, x, y, w, h } = VIEW;

  function draw(source: HTMLVideoElement | HTMLImageElement, frame: Framing) {
    const photo = source instanceof HTMLImageElement;
    const sw = photo ? source.naturalWidth : source.videoWidth;
    const sh = photo ? source.naturalHeight : source.videoHeight;
    const fit = (photo ? Math.min : Math.max)(width / sw, height / sh) * frame.zoom;
    view!.fillStyle = '#19191c';
    view!.fillRect(0, 0, width, height);
    view!.drawImage(
      source,
      (width - sw * fit) / 2 + frame.dx,
      (height - sh * fit) / 2 + frame.dy,
      sw * fit,
      sh * fit
    );
  }

  function focusPhoto(photo: HTMLImageElement) {
    // Locate the LCD before downscaling a whole portrait photo into the preview.
    const ratio = Math.min(1, 960 / Math.max(photo.naturalWidth, photo.naturalHeight));
    const sw = Math.round(photo.naturalWidth * ratio),
      sh = Math.round(photo.naturalHeight * ratio);
    const small = surface(sw, sh);
    small.drawImage(photo, 0, 0, sw, sh);
    const box = findDisplay(small.getImageData(0, 0, sw, sh));
    if (!box) return centered();
    const fit = Math.min(width / sw, height / sh);
    const zoom = Math.min(16, Math.max(1, (0.93 * Math.min(w / box.w, h / box.h)) / fit));
    return {
      zoom,
      dx: (sw / 2 - box.x - box.w / 2) * fit * zoom,
      dy: (sh / 2 - box.y - box.h / 2) * fit * zoom,
    };
  }

  function read() {
    crop.drawImage(canvas, x, y, w, h, 0, 0, 390, 130);
    const image = crop.getImageData(0, 0, 390, 130);
    const lcd = findDisplay(image);
    if (lcd) {
      // Preserve the actual aspect ratio. Dark blue strokes stand out from the backlight.
      const k = 600 / 390;
      const cw = Math.min(390, Math.round((lcd.w / lcd.h) * 126));
      const ch = Math.round((cw * lcd.h) / lcd.w);
      crop.drawImage(canvas, x + lcd.x * k, y + lcd.y * k, lcd.w * k, lcd.h * k, 0, 0, cw, ch);
      return inspectDisplay(crop.getImageData(0, 0, cw, ch), true);
    }
    return inspectDisplay(image);
  }
  return { draw, focusPhoto, read };
}

// Require agreement over distinct video frames. Do not accumulate across pauses.
export function stableDisplay() {
  let prev = '',
    count = 0,
    last = -Infinity;
  return (value: string | null, time: number) => {
    if (!value || value !== prev || time - last > 650 || time <= last) count = 0;
    prev = value ?? '';
    last = time;
    return value && Number(value) > 0 && ++count >= 3 ? value : null;
  };
}
