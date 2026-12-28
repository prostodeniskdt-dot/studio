// The recognizer works on small local RGBA buffers. No image or device state is retained.
export const MAX_GRAMS = 5000;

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
    // Relative colour survives a change of exposure. Exclude dark blue digit ink.
    if (b >= 36 && g >= b * 0.56 && g <= b && b - r >= b * 0.18 && g - r >= b * 0.065) blue[i] = 1;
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

// A small blur suppresses isolated sensor noise without erasing decimal points.
function smooth(level: Uint8Array, width: number) {
  const clean = level.slice();
  for (let i = width + 1; i < level.length - width - 1; i++) {
    if (i % width === 0 || i % width === width - 1) continue;
    clean[i] =
      (4 * level[i] +
        2 * (level[i - 1] + level[i + 1] + level[i - width] + level[i + width]) +
        level[i - width - 1] +
        level[i - width + 1] +
        level[i + width - 1] +
        level[i + width + 1] +
        8) >>
      4;
  }
  return clean;
}

// Shadows on unlit LCDs: compare each pixel to the surrounding display rather
// than treating the entire dark half as a digit. Integral sums keep this linear.
function localContrast(level: Uint8Array, width: number, height: number) {
  const stride = width + 1;
  const sum = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += level[y * width + x];
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + row;
    }
  }
  const radius = Math.round(height * 0.14);
  const delta = new Int16Array(level.length);
  for (let y = 0; y < height; y++) {
    const t = Math.max(0, y - radius),
      b = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const l = Math.max(0, x - radius),
        r = Math.min(width, x + radius + 1);
      const total = sum[b * stride + r] - sum[b * stride + l] - sum[t * stride + r] + sum[t * stride + l];
      delta[y * width + x] = Math.round(level[y * width + x] - total / ((r - l) * (b - t)));
    }
  }
  return delta;
}

export type DisplayScan = { value: string | null; hint: string };

export function inspectDisplay({ data, width, height }: Pixels, blue = false): DisplayScan {
  const size = width * height;
  const light = new Uint8Array(size);
  const histogram = new Uint32Array(256);
  let white = 0,
    edges = 0;
  for (let i = 0; i < size; i++) {
    const r = data[4 * i],
      g = data[4 * i + 1],
      b = data[4 * i + 2];
    light[i] = (r * 77 + g * 150 + b * 29) >> 8;
    histogram[light[i]]++;
    if (r > 244 && g > 244 && b > 244) white++;
    if (i > width && (Math.abs(light[i] - light[i - 1]) > 12 || Math.abs(light[i] - light[i - width]) > 12))
      edges++;
  }
  function quantile(f: number) {
    let total = 0;
    for (let i = 0; i < 256; i++) if ((total += histogram[i]) >= size * f) return i;
    return 255;
  }
  const low = quantile(0.01),
    high = quantile(0.99);
  const dark = 'Мало света · подсветите дисплей';
  const glare = 'Блик · измените угол съёмки';
  const focus = 'Держите телефон ровно и дайте камере сфокусироваться';
  const hint =
    high < 65
      ? dark
      : white > size * 0.05
        ? glare
        : edges < size * 0.006
          ? focus
          : 'Поместите все цифры в рамку';
  if (high < 18) return { value: null, hint: dark };
  // A bright reflection on coloured backlighting can erase a whole segment.
  if (blue && white > size * 0.01) return { value: null, hint: glare };
  if (high - low < 12) return { value: null, hint };
  const dim = high < 110 || high - low < 48;
  let level = light;
  if (blue) {
    level = new Uint8Array(size);
    // Scale the blue ink threshold with backlight brightness, not room brightness.
    const gain = Math.min(6, Math.max(1, 185 / quantile(0.8)));
    histogram.fill(0);
    for (let i = 0; i < size; i++) {
      const r = data[i * 4],
        g = data[i * 4 + 1],
        b = data[i * 4 + 2];
      // JPEG chroma subsampling can wash out a small decimal point.
      // Keep dark details from the higher-resolution luminance channel in
      // the digit area. The top strip may contain tiny unit glyphs.
      const chroma = (b - Math.max(r, g)) * gain;
      const ink = chroma - 0.65 * Math.max(0, g * gain - 80);
      const detail = Math.min(1, Math.max(0, chroma / 34)) * (167 - light[i] * gain);
      level[i] = Math.min(255, Math.max(0, ink, i > size * 0.2 ? detail : 0));
      histogram[level[i]]++;
    }
  }
  if (dim) level = smooth(level, width);
  const mask = new Uint8Array(size);
  const votes = new Map<string, number>();
  function vote() {
    const value = readMask(mask, width, height);
    if (value) votes.set(value, (votes.get(value) ?? 0) + 1);
  }
  const peak = blue ? quantile(0.99) : high;
  for (const fraction of [0.42, 0.5, 0.58]) {
    const cut = blue ? Math.max(59, peak * (fraction + 0.1)) : low + (high - low) * fraction;
    for (let i = 0; i < size; i++) mask[i] = level[i] > cut ? 1 : 0;
    if (!blue && mask[0]) for (let i = 0; i < size; i++) mask[i] ^= 1;
    vote();
  }
  if (!blue && !votes.size) {
    const delta = localContrast(dim ? level : smooth(level, width), width, height);
    for (const sign of [-1, 1]) {
      for (const fraction of [0.18, 0.24, 0.3]) {
        const cut = Math.max(5, (high - low) * fraction);
        for (let i = 0; i < size; i++) mask[i] = delta[i] * sign > cut ? 1 : 0;
        vote();
      }
    }
  }
  if (votes.size !== 1) return { value: null, hint };
  const [value, count] = Array.from(votes)[0];
  return { value: count >= 2 ? value : null, hint };
}

export function readDisplay(pixels: Pixels, blue = false) {
  return inspectDisplay(pixels, blue).value;
}
