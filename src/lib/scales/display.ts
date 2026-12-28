// The recognizer works on small local RGBA buffers. No image or device state is retained.
import { MAX_GRAMS } from './renpho';

type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>;
export type DisplayUnit = 'g' | 'oz';
export function asGrams(text: string, unit: DisplayUnit | null): number | null {
  if (!unit || !/^\d{1,4}([.,]\d{1,2})?$/.test(text)) return null;
  const n = Number(text.replace(',', '.')) * (unit === 'oz' ? 28.349523125 : 1);
  const grams = Math.round(n);
  return grams > 0 && grams <= MAX_GRAMS ? grams : null;
}

type Box = { x: number; y: number; w: number; h: number };

// Find a blue backlit LCD in a wider photo, including its blank left side.
// Select one connected area so unrelated blue objects cannot stretch its bounds.
export function findDisplay({ data, width, height }: Pixels): Box | null {
  const size = width * height;
  const blue = new Uint8Array(size);
  const queue = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    const r = data[i * 4],
      g = data[i * 4 + 1],
      b = data[i * 4 + 2];
    if (b > 165 && g > 125 && b - r > 48 && g - r > 18 && b >= g) blue[i] = 1;
  }
  let best: Box | null = null,
    area = 0;
  for (let i = 0; i < size; i++) {
    if (!blue[i]) continue;
    let l = width,
      r = 0,
      t = height,
      b = 0,
      tail = 1;
    blue[i] = 0;
    queue[0] = i;
    for (let head = 0; head < tail; head++) {
      const j = queue[head],
        x = j % width,
        y = Math.floor(j / width);
      l = Math.min(x, l);
      r = Math.max(x, r);
      t = Math.min(t, y);
      b = Math.max(b, y);
      for (const k of [j - width, j + width, x ? j - 1 : -1, x + 1 < width ? j + 1 : -1]) {
        if (blue[k]) {
          blue[k] = 0;
          queue[tail++] = k;
        }
      }
    }
    const w = r - l + 1,
      h = b - t + 1;
    if (
      tail > area &&
      w >= 48 &&
      h >= 18 &&
      w / h > 1.5 &&
      w / h < 5 &&
      tail > w * h * 0.52 &&
      l &&
      t &&
      r < width - 1 &&
      b < height - 1
    ) {
      area = tail;
      best = { x: l, y: t, w, h };
    }
  }
  return best;
}

// Top, upper-right, lower-right, bottom, lower-left, upper-left, centre.
const patterns = [
  '1111110',
  '0110000',
  '1101101',
  '1111001',
  '0110011',
  '1011011',
  '1011111',
  '1110000',
  '1111111',
  '1111011',
];

function readDigit(mask: Uint8Array, stride: number, x: number, y: number, w: number, h: number) {
  // Probe short strips across each stroke. Gaps between LCD segments are intentional.
  function coverage(x0: number, x1: number, y0: number, y1: number, horizontal: boolean) {
    let hits = 0;
    const left = Math.round(x0 * w),
      right = Math.round(x1 * w);
    const top = Math.round(y0 * h),
      bottom = Math.round(y1 * h);
    for (let i = horizontal ? left : top; i < (horizontal ? right : bottom); i++) {
      for (let j = horizontal ? top : left; j < (horizontal ? bottom : right); j++) {
        const pos = (y + (horizontal ? j : i)) * stride + x + (horizontal ? i : j);
        if (mask[pos]) {
          hits++;
          break;
        }
      }
    }
    return hits / (horizontal ? right - left : bottom - top);
  }
  if (w / h < 0.045 || w / h > 0.86) return -1;
  if (w / h < 0.24) {
    return coverage(0, 1, 0.06, 0.94, false) > 0.8 ? 1 : -1;
  }
  if (w / h < 0.29) return -1;
  const bars = [
    coverage(0.27, 0.73, 0, 0.18, true),
    coverage(0.62, 1, 0.19, 0.38, false),
    coverage(0.62, 1, 0.62, 0.81, false),
    coverage(0.27, 0.73, 0.82, 1, true),
    coverage(0, 0.38, 0.62, 0.81, false),
    coverage(0, 0.38, 0.19, 0.38, false),
    coverage(0.27, 0.73, 0.39, 0.61, true),
  ];
  if (bars.some((n) => n > 0.33 && n < 0.69)) return -1;
  // A solid block (or the side of another object) is not an 8.
  if (coverage(0.42, 0.58, 0.21, 0.36, false) > 0.4 || coverage(0.42, 0.58, 0.64, 0.79, false) > 0.4)
    return -1;
  const d = patterns.indexOf(bars.map((n) => (n >= 0.69 ? '1' : '0')).join(''));
  return d === 1 ? -1 : d;
}

function readMask(mask: Uint8Array, width: number, height: number) {
  const points: number[] = [];
  let top = height,
    bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!mask[i]) continue;
      if (!x || !y || x === width - 1 || y === height - 1) return null;
      if (mask[i - 1] + mask[i + 1] + mask[i - width] + mask[i + width] < 2) continue;
      top = Math.min(top, y);
      bottom = y;
      points.push(i);
    }
  }
  const span = bottom - top + 1;
  if (span < height * 0.31 || points.length < 50 || points.length > mask.length * 0.55) return null;

  // Straighten slanted strokes by finding the shear with the sharpest column peaks.
  const pad = Math.ceil(height * 0.2),
    stride = width + 2 * pad;
  const columns = new Uint16Array(stride);
  let best = -1,
    shear = 0;
  for (let s = -6; s <= 6; s++) {
    columns.fill(0);
    for (const i of points) columns[pad + (i % width) + Math.round(s * 0.03 * Math.floor(i / width))]++;
    let score = 0;
    for (const n of columns) score += n * n;
    if (score > best) {
      best = score;
      shear = s * 0.03;
    }
  }
  const flat = new Uint8Array(stride * height);
  columns.fill(0);
  for (const i of points) {
    const y = Math.floor(i / width),
      x = pad + (i % width) + Math.round(shear * y);
    flat[y * stride + x] = 1;
    columns[x]++;
  }
  const boxes: Box[] = [];
  for (let x = 0; x < stride; x++) {
    if (columns[x] < 2) continue;
    const first = x;
    let lo = height,
      hi = 0;
    while (columns[x] >= 2) {
      for (let y = top; y <= bottom; y++)
        if (flat[y * stride + x]) {
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
      x++;
    }
    boxes.push({ x: first, y: lo, w: x - first, h: hi - lo + 1 });
  }
  const maxH = Math.max(0, ...boxes.map((b) => b.h));
  if (maxH < height * 0.31) return null;
  let text = '',
    last: Box | undefined;
  for (const b of boxes) {
    if (b.h < maxH * 0.21 && b.w < maxH * 0.19 && b.y < top + span * 0.23) continue; // unit above digits
    if (b.h < maxH * 0.21 && b.w < maxH * 0.19 && b.y > bottom - maxH * 0.25) {
      if (!text || text.includes('.') || b.w < 2 || b.h < 2) return null;
      text += '.';
      continue;
    }
    if (
      b.h < maxH * 0.76 ||
      (last && (Math.abs(b.y - last.y) > maxH * 0.24 || b.x - last.x - last.w > maxH * 0.85))
    )
      return null;
    const digit = readDigit(flat, stride, b.x, b.y, b.w, b.h);
    if (digit < 0) return null;
    text += digit;
    last = b;
  }
  return /^\d{1,4}([.]\d{1,2})?$/.test(text) ? text : null;
}

// For the blue display, classify the deep blue ink independently of the bezel.
// For neutral displays, try both LCD polarities. Require threshold agreement.
export function readDisplay({ data, width, height }: Pixels, blue = false): string | null {
  const size = width * height;
  const level = new Uint8Array(size),
    histogram = new Uint32Array(256);
  for (let i = 0; i < size; i++) {
    const r = data[4 * i],
      g = data[4 * i + 1],
      b = data[4 * i + 2];
    level[i] = blue
      ? Math.max(0, b - Math.max(r, g) - 0.65 * Math.max(0, g - 80))
      : (r * 77 + g * 150 + b * 29) >> 8;
    histogram[level[i]]++;
  }
  function quantile(f: number) {
    let total = 0;
    for (let i = 0; i < 256; i++) if ((total += histogram[i]) >= size * f) return i;
    return 255;
  }
  const lo = quantile(0.01),
    hi = quantile(0.99);
  if (!blue && hi - lo < 30) return null;
  const mask = new Uint8Array(size);
  const votes = new Map<string, number>();
  for (const fraction of [0.42, 0.5, 0.58]) {
    const cut = blue ? Math.max(59, hi * (fraction + 0.1)) : lo + (hi - lo) * fraction;
    for (let i = 0; i < size; i++) mask[i] = level[i] > cut ? 1 : 0;
    if (!blue && mask[0]) for (let i = 0; i < size; i++) mask[i] ^= 1;
    const text = readMask(mask, width, height);
    if (text) votes.set(text, (votes.get(text) ?? 0) + 1);
  }
  if (votes.size !== 1) return null;
  const [text, count] = Array.from(votes)[0];
  return count >= 2 ? text : null;
}
