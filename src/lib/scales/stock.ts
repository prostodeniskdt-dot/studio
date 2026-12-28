import { calculateVolumeMl } from '@/lib/calculator';
import type { Product } from '@/lib/types';
import type { StockMode } from '@/lib/inventory-import/row-handling';
import { MAX_GRAMS } from './display';

export function weighedStock(grams: number, mode: StockMode, product: Product):
  { value: number } | { error: string } {
  if (!Number.isInteger(grams) || grams <= 0 || grams > MAX_GRAMS) return { error: 'Проверьте вес.' };
  if (mode === 'grams') return { value: grams };
  if (mode === 'kilograms') return { value: grams / 1000 };
  if (mode !== 'volume_ml') return { error: 'Штуки учитываются вручную.' };
  const result = calculateVolumeMl({
    bottleVolumeMl: product.bottleVolumeMl,
    fullBottleWeightG: product.fullBottleWeightG,
    emptyBottleWeightG: product.emptyBottleWeightG,
    currentWeightG: grams,
  });
  if (!result.ok) return { error: result.errors.join(' ') };
  if (result.warnings.length) return { error: result.warnings.join(' ') };
  return { value: result.volumeMl };
}
