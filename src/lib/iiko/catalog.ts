import { guessCategoryFromText } from '../inventory-import/category-guess';
import { normalizeForMatch, parseVolumeMlFromText } from '../inventory-import/normalize';
import { extractVolume } from '../utils';

export function iikoHost(value: string) {
  // Only hosted iikoOffice. No credentials in URLs, alternate ports, redirects or arbitrary hosts.
  return /^(?:https:\/\/)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.iiko\.it)(?::443)?(?:\/resto)?\/?$/i
    .exec(value.trim())?.[1].toLowerCase();
}

export type Item = {
  id: string;
  name: string;
  group: string;
  num: string;
  ml: number;
  category: ReturnType<typeof guessCategoryFromText>;
  alcohol: boolean;
};

type Entity = Record<string, unknown>;
const isEntity = (v: unknown): v is Entity => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';

export function readItems(products: unknown[], groups: unknown[]): Item[] {
  const tree = new Map(groups.filter(isEntity).map(g => [text(g.id), g]));
  function path(parent: unknown) {
    const parts: string[] = [];
    const seen = new Set<string>();
    for (let key = text(parent); key && !seen.has(key) && seen.size < 12;) {
      seen.add(key);
      const group = tree.get(key);
      if (!group || group.deleted) break;
      parts.unshift(text(group.name).slice(0, 120));
      key = text(group.parent);
    }
    return parts.filter(Boolean).join(' / ');
  }

  const items = new Map<string, Item>();
  for (const p of products) {
    if (!isEntity(p) || p.type !== 'GOODS' || p.deleted || p.isDeleted) continue;
    const id = text(p.id);
    const name = text(p.name);
    const num = typeof p.num === 'number' ? String(p.num) : text(p.num);
    if (!id || !name || id.length > 100 || name.length > 500 || num.length > 120) continue;
    const group = path(p.parent);
    const category = guessCategoryFromText(group.split(' / ').at(-1) ?? '', name);
    const label = normalizeForMatch(group + ' ' + name);
    const excluded = /безалког|без алкоголя|(?:^|\s)б\/?а(?:\s|$)|non[- ]?alcohol|alcohol[- ]?free|\b0(?:\.0+)?\s*%/u.test(label);
    const alcohol = !excluded && category !== 'Syrup' &&
      (p.isAlcohol === true || category !== 'Other' || /алкогол|спиртн|alcohol|spirits/u.test(label));
    // The unit capacity is not necessarily the volume of a retail bottle.
    const size = parseVolumeMlFromText(name);
    const ml = size && size <= 5000 && !/\d\s*[xх×*]\s*\d/iu.test(name) ? size : 0;
    items.set(id, {id, name, num, group, category, alcohol, ml});
  }
  return [...items.values()];
}

type Card = {id:string; name:string; externalCode:string|null; bottleVolumeMl:number};
function key(name: string, ml: number) {
  const normalized = normalizeForMatch(extractVolume(name).baseName);
  return ml ? normalized.replace(/\s+0\.\d{1,3}$/, '') : normalized;
}

// Never overwrite or restore a card on import, even when its SKU or name has changed.
export function duplicates(cards: Card[]) {
  const ids = new Set<string>();
  const codes = new Set<string>();
  const sizes = new Map<string, Set<number>>();
  function add(p: Card) {
    ids.add(p.id);
    if (p.externalCode?.trim()) codes.add(normalizeForMatch(p.externalCode));
    const k = key(p.name, p.bottleVolumeMl);
    const volumes = sizes.get(k) ?? new Set<number>();
    volumes.add(p.bottleVolumeMl);
    sizes.set(k, volumes);
  }
  cards.forEach(add);
  function has(p: Card) {
    const volumes = sizes.get(key(p.name, p.bottleVolumeMl));
    return ids.has(p.id) || (!!p.externalCode && codes.has(normalizeForMatch(p.externalCode))) ||
      (!!volumes && (!p.bottleVolumeMl || volumes.has(0) || volumes.has(p.bottleVolumeMl)));
  }
  return {has, add};
}
