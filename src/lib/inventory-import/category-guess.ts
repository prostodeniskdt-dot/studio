import type { ProductCategory } from '@/lib/types';
import { normalizeForMatch } from './normalize';

// JS word boundaries do not work with Cyrillic. Match tokens, never fragments
// inside unrelated words such as «ромашка» or «ароматик».
const rules: [ProductCategory, RegExp][] = [
  ['Syrup', /^(сироп\w*|сиропы|syrups?)$/u],
  ['Vermouth', /^(вермуты?|vermouth)$/u],
  ['Absinthe', /^(абсент|absinthe)$/u],
  ['Bitters', /^(биттеры?|биттерс|амаро|bitters?|amaro)$/u],
  ['Liqueur', /^(ликеры?|liqueurs?|самбука|апероль)$/u],
  ['Whiskey', /^(виски|whiske?y|bourbon|scotch|бурбон|скотч)$/u],
  ['Rum', /^(ром|ромы|rum|rhum|кашаса)$/u],
  ['Vodka', /^(водк[аи]|vodka)$/u],
  ['Gin', /^(джин|джины|gin)$/u],
  ['Tequila', /^(текила|текилы|мескаль|tequila|mezcal)$/u],
  ['Brandy', /^(коньяк[и]?|арманьяк|кальвадос|бренди|brandy|cognac|писко)$/u],
  ['Wine', /^(вин[оа]|wine|хересы?|портвейны?|шампанское|игристое)$/u],
  ['Beer', /^(пиво|beer|сидр)$/u],
];
function category(text: string) {
  const tokens = normalizeForMatch(text).split(/[^\p{L}]+/u);
  return rules.find(([, re]) => tokens.some(token => re.test(token)))?.[0];
}
export function guessCategoryFromText(group: string, name: string): ProductCategory {
  const explicit = category(name);
  if (explicit) return explicit;
  if (/мартини|карпано|долин|пунт э мес/iu.test(name)) return 'Vermouth';
  return category(group) ?? 'Other';
}
