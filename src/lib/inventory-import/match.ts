import type { BlankParsedRow } from './types';
import { normalizeForMatch, parseVolumeMlFromText, levenshtein } from './normalize';

export type ProductMatchCandidate = {
  id: string;
  name: string;
  barcode: string | null;
  externalCode: string | null;
  isPremix: boolean;
  bottleVolumeMl?: number;
  emptyBottleWeightG?: number | null;
  usesVolumeCalculator?: boolean;
};

const code = (v?: string | null) => (v ?? '').replace(/\s/g, '');
export function findBestProductMatch(row: BlankParsedRow, candidates: ProductMatchCandidate[], wantPremix: boolean,
  options: { exactOnly?: boolean; usesVolumeCalculator?: boolean } = {}
): { productId: string; score: number } | null {
  const bc = code(row.barcode);
  const external = code(row.code);
  const name = normalizeForMatch(row.name);
  const volume = row.volumeConflict ? 0 : row.bottleMl ?? parseVolumeMlFromText(row.name);
  let best: { productId: string; score: number } | null = null;
  let ambiguous = false;
  for (const p of candidates) {
    if (p.isPremix !== wantPremix) continue;
    if (options.usesVolumeCalculator != null && p.usesVolumeCalculator != null &&
        options.usesVolumeCalculator !== p.usesVolumeCalculator) continue;
    const candidateMl = p.bottleVolumeMl ?? parseVolumeMlFromText(p.name);
    if (volume != null && candidateMl != null && volume !== candidateMl) continue;
    if (row.tareG && p.emptyBottleWeightG && row.tareG !== p.emptyBottleWeightG) continue;
    if (bc && code(p.barcode) && bc !== code(p.barcode)) continue;
    if (external && code(p.externalCode) && external !== code(p.externalCode)) continue;
    const pn = normalizeForMatch(p.name);
    let score = 0;
    if (/^\d{8,}$/.test(bc) && bc === code(p.barcode)) score = 1000;
    else if (external && external === code(p.externalCode)) score = 980;
    else if (pn && pn === name) score = 900;
    else if (!options.exactOnly && pn && name && String(pn.match(/\d+/g)) === String(name.match(/\d+/g))) {
      score = 800 - Math.round(300 * levenshtein(pn, name) / Math.max(pn.length, name.length));
    }
    if (score < 770) continue;
    if (!best || score > best.score) {
      best = { productId: p.id, score };
      ambiguous = false;
    } else if (score === best.score && p.id !== best.productId) ambiguous = true;
  }
  if (ambiguous && options.exactOnly) {
    throw new Error('Несколько карточек для «' + row.name + '». Укажите артикул или штрихкод.');
  }
  return ambiguous ? null : best;
}
