import rows from './archive.json';
import { normalizeForMatch } from '../inventory-import/normalize';

// Curated from INNVENTsuperblanc894S v.4.2.xlsx. Russian and English sheets
// have different row orders. A missing/conflicting value is deliberately null.
export type ArchiveCard = typeof rows[number];
export const archive = rows;
export const archiveByName = new Map(rows.map(r => [normalizeForMatch(r.name), r]));
export function archiveCard(name: string) {
  return archiveByName.get(normalizeForMatch(name));
}
export function archiveWeight(card: ArchiveCard) {
  if (card.warning || !card.tare || !card.ml || !card.density) return null;
  return Math.round(card.tare + card.ml * card.density);
}
