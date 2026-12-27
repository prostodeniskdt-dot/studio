import { resemblesLegacyEstimate } from '../bottle-weight-estimate';
import { archiveCard, archiveWeight, type ArchiveCard } from './archive';
import { normalizeForMatch } from '../inventory-import/normalize';
import { guessCategoryFromText } from '../inventory-import/category-guess';
import { extractVolume } from '../utils';

type Bottle = { name: string; bottleVolumeMl: number; emptyBottleWeightG?: number | null;
  fullBottleWeightG?: number | null; isPremix?: boolean; usesVolumeCalculator?: boolean };
export function matchesBottle(p: Bottle, card: ArchiveCard) {
  if (p.isPremix || p.usesVolumeCalculator === false) return false;
  const name = normalizeForMatch(p.name);
  return [card.name, card.english].some(alias => {
    if (!alias || !name) return false;
    if (name === normalizeForMatch(alias)) return true;
    return !!p.bottleVolumeMl && card.ml === p.bottleVolumeMl &&
      name === normalizeForMatch(extractVolume(alias).baseName).replace(/\s+0\.\d{1,3}$/, '');
  });
}

// Never propose replacing a value. Even a small difference in tare may be
// a different edition, in which case mixing two profiles is unsafe.
export function suggest(card: ArchiveCard, p?: Bottle) {
  if (card.warning || !card.ml) return null;
  if (p && (!matchesBottle(p, card) || (p.bottleVolumeMl && p.bottleVolumeMl !== card.ml) ||
    (p.emptyBottleWeightG != null && p.emptyBottleWeightG !== card.tare))) return null;
  const full = archiveWeight(card);
  if (p?.fullBottleWeightG != null && card.tare && card.tare >= p.fullBottleWeightG) return null;
  const fields = {
    ...(!p?.bottleVolumeMl && {bottleVolumeMl: card.ml}),
    ...(p?.emptyBottleWeightG == null && card.tare && {emptyBottleWeightG: card.tare}),
    ...(p?.fullBottleWeightG == null && full && {fullBottleWeightG: full}),
  };
  return Object.keys(fields).length ? fields : null;
}
export function archiveFields(card: ArchiveCard) {
  return {name:card.name, category:guessCategoryFromText(card.group,card.name), ...suggest(card)};
}
export function mayBeEstimate(p: Bottle) {
  if (p.fullBottleWeightG == null || !p.emptyBottleWeightG || !p.bottleVolumeMl) return false;
  const card = archiveCard(p.name);
  return resemblesLegacyEstimate(p.bottleVolumeMl, p.emptyBottleWeightG, p.fullBottleWeightG) ||
    !!(card && card.ml === p.bottleVolumeMl && card.tare === p.emptyBottleWeightG &&
      archiveWeight(card) === p.fullBottleWeightG);
}
