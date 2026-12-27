/**
 * Единые правила нормализации для матчинга и отпечатка списка.
 */
export function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKC')
    .replace(/\u00a0/g, ' ')
    .replace(/ё/g, 'е')
    .replace(/,/g, '.')
    .replace(/[^\p{L}\p{N}\s.%/+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function rowFingerprintKey(row: {
  code: string;
  barcode: string;
  name: string;
}): string {
  const code = normalizeForMatch(row.code).replace(/\s/g, '');
  const barcode = normalizeForMatch(row.barcode).replace(/\s/g, '');
  const name = normalizeForMatch(row.name);
  if (barcode.length > 4) return `b:${barcode}`;
  if (code.length > 0) return `c:${code}|${name}`;
  return `n:${name}`;
}

/**
 * Извлекает литраж из текстовой части названия («0,75л», «0.7 л», «700 мл»).
 */
export function parseVolumeMlFromText(text: string): number | undefined {
  const t = normalizeForMatch(text).replace(/\s+/g, ' ');
  // Prefer the last package size. A preceding «12л» can mean 12 years.
  const last = t.match(/(?:^|\s)(0[.]\d{1,3})$/);
  if (last) return Math.round(Number(last[1]) * 1000) || undefined;
  const matches = t.matchAll(/(?:^|\s)(\d+(?:\.\d+)?)\s*(мл|ml|л|l|cl)(?![\p{L}\p{N}])/giu);
  let result: number | undefined;
  for (const [, number, unit] of matches) {
    if (unit === 'л' && Number(number) >= 5 && /виски|whiske?y|скотч|коньяк/u.test(t)) continue;
    const ml = Math.round(Number(number) * (unit === 'cl' ? 10 : unit.length === 1 ? 1000 : 1));
    if (ml > 0) result = ml;
  }
  return result;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const v0 = new Array<number>(b.length + 1);
  const v1 = new Array<number>(b.length + 1);
  for (let i = 0; i <= b.length; i++) v0[i] = i;
  for (let i = 0; i < a.length; i++) {
    v1[0] = i + 1;
    for (let j = 0; j < b.length; j++) {
      const cost = a[i] === b[j] ? 0 : 1;
      v1[j + 1] = Math.min(v1[j] + 1, v0[j + 1] + 1, v0[j] + cost);
    }
    for (let j = 0; j <= b.length; j++) v0[j] = v1[j];
  }
  return v0[b.length];
}
