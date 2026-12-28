import { stableDisplay } from '@/lib/scales/camera';
import { asGrams, findDisplay, inspectDisplay, readDisplay } from '@/lib/scales/display';

// Independent raster fixture with separated strokes, shadows and a slight tilt.
function lcd(text: string, color = 'blue', lean = 0, tilt = 0) {
  const width = 400,
    height = 128;
  const data = new Uint8ClampedArray(width * height * 4);
  const lit = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgecd', 'abc', 'abcdefg', 'abcdfg'];
  const rects = [
    [6, 0, 29, 8],
    [34, 6, 8, 39],
    [34, 51, 8, 39],
    [6, 88, 29, 8],
    [0, 51, 8, 39],
    [0, 6, 8, 39],
    [7, 44, 28, 8],
  ];
  function ink(x: number, y: number) {
    const row = Math.round(y - 17 - (x - 200) * tilt);
    const col = Math.round(x - 100 - row * lean);
    const index = Math.floor(col / 57),
      ch = text[index],
      dx = col - index * 57;
    if (ch === '-' && row > 45 && row < 53 && dx < 35) return true;
    if (ch === '.' && row >= 90 && row < 96 && dx < 6) return true;
    if (!ch || ch === '.' || ch === '-') return false;
    return rects.some(
      ([l, t, w, h], j) =>
        lit[Number(ch)].includes('abcdefg'[j]) && row >= t && row < t + h && dx >= l && dx < l + w
    );
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const on = ink(x, y),
        shade = (color === 'black' ? on : !on) ? 200 : 22;
      const rgb = color === 'blue' ? (on ? [9, 40, 164] : [136, 210, 254]) : [shade, shade, shade];
      for (let i = 0; i < 3; i++)
        data[(y * width + x) * 4 + i] = rgb[i] + Math.round(9 * Math.sin(x / 58) + 3 * Math.cos(y));
    }
  return { data, width, height };
}
test.each(['201', '7.85', '1261', '1350', '48', '9', '800', '1', '3210', '5000', '0.00', '1111'])(
  'read LCD %s',
  (text) => {
    for (const style of ['black', 'gray', 'blue']) {
      expect(readDisplay(lcd(text, style, 0, 0), style === 'blue')).toBe(text);
      expect(readDisplay(lcd(text, style, 0.1, -0.05), style === 'blue')).toBe(text);
    }
  }
);
test('reject unrelated, negative or unreadable images', () => {
  expect(readDisplay(lcd('-42', 'gray'))).toBeNull();
  expect(readDisplay(lcd('', 'gray'))).toBeNull();
  expect(findDisplay(lcd('', 'gray'))).toBeNull();
  expect(readDisplay(lcd('1.2.3', 'gray'))).toBeNull();
});
test('no guessing missing units or invalid grams', () => {
  expect(asGrams('7.85', null)).toBeNull();
  expect(asGrams('7,85', 'oz')).toBe(223);
  expect(asGrams('201', 'g')).toBe(201);
  for (const bad of ['', '0', '-1', '5001', '1.2.3', '1e3', '1г']) expect(asGrams(bad, 'g')).toBeNull();
});

test('three readings must be consecutive, current and positive', () => {
  const read = stableDisplay();
  expect(read('0', 0)).toBeNull();
  expect(read('0', 240)).toBeNull();
  expect(read('0', 480)).toBeNull();
  expect(read('201', 720)).toBeNull();
  expect(read('201', 960)).toBeNull();
  expect(read('201', 2000)).toBeNull();
  expect(read(null, 2240)).toBeNull();
  expect(read('201', 2480)).toBeNull();
  expect(read('202', 2720)).toBeNull();
  expect(read('202', 2960)).toBeNull();
  expect(read('202', 3200)).toBe('202');
});

test('dim displays retain all digits and the decimal point in sensor noise', () => {
  for (const style of ['blue', 'gray', 'black']) {
    const pixels = lcd('7.85', style, 0.07, -0.04);
    pixels.data.forEach((value, i) => {
      pixels.data[i] = value * 0.16 + ((i * 37) % 7) - 3;
    });
    expect(readDisplay(pixels, style === 'blue')).toBe('7.85');
  }
});

test('reject a blown reflection and an unlit display with specific guidance', () => {
  const pixels = lcd('201');
  for (let y = 30; y < 90; y++) {
    pixels.data.fill(255, 4 * (y * pixels.width + 156), 4 * (y * pixels.width + 188));
  }
  expect(inspectDisplay(pixels, true)).toEqual({ value: null, hint: expect.stringMatching(/Блик/) });
  pixels.data.fill(7);
  expect(inspectDisplay(pixels)).toEqual({ value: null, hint: expect.stringMatching(/Мало света/) });
});

test('locally adjust to uneven light across a gray LCD', () => {
  const pixels = lcd('201', 'gray');
  pixels.data.forEach((value, i) => {
    const x = Math.floor(i / 4) % pixels.width;
    pixels.data[i] = 20 + 0.4 * value + (120 * x) / pixels.width;
  });
  expect(readDisplay(pixels)).toBe('201');
});

test('a dark decimal survives JPEG colour loss', () => {
  const pixels = lcd('7.85', 'blue');
  for (let i = 0; i < pixels.width * pixels.height; i++) {
    const x = i % pixels.width;
    // The tiny dot has retained its darkness but its colour has mixed with the panel.
    if (x >= 157 && x < 163 && pixels.data[i * 4] < 40) pixels.data.set([35, 62, 102], i * 4);
    for (let k = 0; k < 3; k++) pixels.data[4 * i + k] *= 0.28;
  }
  expect(readDisplay(pixels, true)).toBe('7.85');
});
