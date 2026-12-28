import { weighedStock } from '@/lib/scales/stock';
import type { Product } from '@/lib/types';

const bottle = { bottleVolumeMl: 700, fullBottleWeightG: 1150, emptyBottleWeightG: 450 } as Product;

test('weigh in stock units, enforce bottle profile and avoid mass to volume assumptions', () => {
  expect(weighedStock(1261, 'grams', bottle)).toEqual({ value:1261 });
  expect(weighedStock(1261, 'kilograms', bottle)).toEqual({ value:1.261 });
  expect(weighedStock(800, 'volume_ml', bottle)).toEqual({ value:350 });
  expect(weighedStock(450, 'volume_ml', bottle)).toEqual({ value:0 });
  for (const g of [0, -1, 200, 1250, 100000]) expect(weighedStock(g, 'volume_ml', bottle)).toHaveProperty('error');
  expect(weighedStock(800,'volume_ml', { ...bottle, fullBottleWeightG: undefined })).toHaveProperty('error');
  expect(weighedStock(800,'pieces', bottle)).toHaveProperty('error');
});
