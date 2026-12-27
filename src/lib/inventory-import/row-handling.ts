import type { BlankParsedRow } from './types';
import { normalizeForMatch, parseVolumeMlFromText } from './normalize';

export const unitLabels = { pieces: 'шт', volume_ml: 'мл', grams: 'г', kilograms: 'кг' };
export type StockMode = keyof typeof unitLabels;
export type ResolvedRowEconomics = {
  usesVolumeCalculator: boolean;
  stockMode: StockMode;
  endStock: number;
  defaultBottleMl: number;
};

export function resolveImportRowEconomics(row: BlankParsedRow): ResolvedRowEconomics {
  const unit = normalizeForMatch(row.unitRaw).replace(/\.$/, '');
  const qty = row.quantityFact ?? 0;
  if (!Number.isFinite(qty) || qty < 0) throw new Error('Проверьте количество для «' + row.name + '»');
  let stockMode: StockMode = 'volume_ml';
  let factor = 1;
  if (/^(шт|штук[аи]?|pcs?|pieces?)$/.test(unit)) stockMode = 'pieces';
  else if (/^(кг|kg|килограмм[аы]?|килограммов)$/.test(unit)) stockMode = 'kilograms';
  else if (/^(г|гр|g|грамм[аы]?|граммов)$/.test(unit)) stockMode = 'grams';
  else if (/^(л|l|литр[аы]?|литров|liters?)$/.test(unit)) factor = 1000;
  else if (!/^(мл|ml|миллилитр[аы]?|миллилитров)$/.test(unit)) {
    throw new Error('Уточните единицу для «' + row.name + '». Поддерживаются мл, л, г, кг и шт.');
  }
  const usesVolumeCalculator = stockMode === 'volume_ml';
  return {
    stockMode, usesVolumeCalculator, endStock: qty * factor,
    defaultBottleMl: usesVolumeCalculator ? (row.volumeConflict ? 0 : row.bottleMl ?? parseVolumeMlFromText(row.name) ?? 0) : 1,
  };
}
