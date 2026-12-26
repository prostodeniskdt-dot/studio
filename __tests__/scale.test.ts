import { decodeRenpho, createWeighing } from '@/lib/scales/renpho';
import { weighedStock } from '@/lib/scales/stock';
import type { Product } from '@/lib/types';

const bottle = { bottleVolumeMl: 700, fullBottleWeightG: 1150, emptyBottleWeightG: 450 } as Product;
function decode(hex: string) {
  const b = Buffer.from('abcd' + hex, 'hex');
  return decodeRenpho(new DataView(b.buffer, b.byteOffset + 2, b.length - 2));
}

test('ES-SNG01 glass bottle capture, including a non-zero view offset', () => {
  // github.com/Eim-make/renpho-ble/blob/main/protocol-fixtures/1261g.json
  expect(decode('55aa100004000004ed04')).toEqual({ grams: 1261, stable: true });
  expect(decode('55aa140004000004ed08')).toEqual({ grams: 1261, stable: false });
  expect(decode('55aa100004ffffffff0f')).toEqual({ grams: -1, stable: true });
  expect(decode('55aa1700010017')).toBe('clear');
  expect(decode('55aa1500010116')).toBe('ignore');
});

test.each(['', '55aa', '55aa100004000004ed05', '55aa100003000004ed03', '55aa10000400001389af', 'aa55100004000004ed04'])('reject malformed or excessive %s', hex => {
  expect(decode(hex)).toBe('invalid');
});

test('same bottle is not counted twice, including after drift', () => {
  const weigh = createWeighing();
  const stable = (grams:number) => weigh({ grams, stable:true }).cycle;
  expect(stable(1261)).toBe(1);
  expect(stable(1261)).toBe(1);
  weigh({ grams: 0, stable: false });
  expect(stable(1259)).toBe(1);
  stable(0);
  expect(stable(1261)).toBe(2);
});

test('weigh in stock units, enforce bottle profile and avoid mass to volume assumptions', () => {
  expect(weighedStock(1261, 'grams', bottle)).toEqual({ value:1261 });
  expect(weighedStock(1261, 'kilograms', bottle)).toEqual({ value:1.261 });
  expect(weighedStock(800, 'volume_ml', bottle)).toEqual({ value:350 });
  expect(weighedStock(450, 'volume_ml', bottle)).toEqual({ value:0 });
  for (const g of [0, -1, 200, 1250, 100000]) expect(weighedStock(g, 'volume_ml', bottle)).toHaveProperty('error');
  expect(weighedStock(800,'volume_ml', { ...bottle, fullBottleWeightG: undefined })).toHaveProperty('error');
  expect(weighedStock(800,'pieces', bottle)).toHaveProperty('error');
});
