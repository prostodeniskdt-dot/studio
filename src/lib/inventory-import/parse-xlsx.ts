import { archiveCard } from '../catalog/archive';
import { parseVolumeMlFromText } from './normalize';
import * as XLSX from 'xlsx';
import { parseBlankLines } from './parse-delimited-text';
import type { BlankParsedRow } from './types';

function referenceRows(wb: XLSX.WorkBook): BlankParsedRow[] | null {
  const reference = wb.Sheets['СУПЕР БЛАНК'];
  if (!reference) return null;
  const rows = XLSX.utils.sheet_to_json<string[]>(reference, { header: 1, defval: '', raw: false });
  if (!/масса пустой бутылки/i.test(rows[0]?.[7] ?? '')) return null;
  // Cached totals for the two rooms are formulas, not manual stock counts.
  const result: BlankParsedRow[] = [];
  let group = '';
  for (const row of rows.slice(1)) {
    const name = row[0]?.replace(/©/g, '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const card = archiveCard(name);
    const namedMl = parseVolumeMlFromText(name);
    const tare = Number(row[7]?.replace(',', '.'));
    const note = row[8]?.trim().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(мл|ml|л|l)?(?=$|\s|[-=(])/iu);
    const noteMl = note && Number(note[1]) > 0
      ? Math.round(Number(note[1]) * (note[2]?.length === 2 ? 1 : Number(note[1]) <= 5 ? 1000 : 1)) : undefined;
    const header = /^(джин|ром|водка|лик[её]ры|виски|пиво|текила|мескаль|прочее)$/iu.test(name);
    if (!card && !namedMl && !(tare > 0) && (header || !row.slice(2, 10).some(v => /[0-9]/.test(v)))) {
      group = name;
      continue;
    }
    const volumeConflict = Boolean((namedMl && noteMl && namedMl !== noteMl) ||
      (card?.warning && !card.ml && !noteMl));
    const bottleMl = volumeConflict ? undefined : namedMl ?? noteMl ?? card?.ml ?? undefined;
    result.push({ group, name, code: '', barcode: '', unitRaw: 'мл', quantityFact: null,
      bottleMl, volumeConflict,
      tareG: !volumeConflict && tare > 0 ? (tare < 5 ? Math.round(tare * 1000) : tare) : undefined });
  }
  return result;
}

export function readSheet(buf: Buffer): BlankParsedRow[] | string {
  const wb = XLSX.read(buf, { type: 'buffer' });
  const reference = referenceRows(wb);
  if (reference) return reference;
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<(string | number | null | undefined)[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });
  const lines = rows.map((row) =>
    row
      .map((cell) => (cell === null || cell === undefined ? '' : String(cell).trim()))
      .join(';')
  );
  return lines.join('\n');
}

export function parseInventoryBlankXlsx(buf: Buffer): BlankParsedRow[] {
  const text = readSheet(buf);
  if (Array.isArray(text)) return text;
  return parseBlankLines(text.split(/\r?\n/), ';');
}
