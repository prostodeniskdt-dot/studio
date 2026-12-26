import { parseBlankDelimitedLines } from './parse-delimited-text';
import type { BlankParsedRow } from './types';

export async function extractInventoryPdfText(buf: Buffer): Promise<string> {
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(buf) });
  try {
    return (await parser.getText()).text;
  } finally {
    await parser.destroy();
  }
}

export function parseBlankRowsFromPdfExtractedText(text: string): BlankParsedRow[] {
  // A bottle weight sheet describes containers, not measured stock.
  if (/масса\s+тары/i.test(text) && /объ[её]м\s+бутылки/i.test(text)) {
    const rows: BlankParsedRow[] = [];
    for (const line of text.split(/\r?\n/)) {
      const match = line.trim().match(/^(.+?)\s+(\d+)\s*мл\s+(\d+(?:[.,]\d+)?)\s*г$/i);
      if (!match) continue;
      rows.push({ name: match[1], group: '', code: '', barcode: '', unitRaw: 'мл',
        bottleMl: Number(match[2]), tareG: Number(match[3].replace(',', '.')), quantityFact: null });
    }
    return rows;
  }
  const lines = text.split(/\r?\n/).filter((l) => l.includes(';'));
  if (lines.length > 2) {
    return parseBlankDelimitedLines(lines.join('\n'), ';');
  }
  return parseBlankDelimitedLines(text, ';');
}

/**
 * PDF: извлекаем текст и пытаемся разобрать так же, как CSV.
 * Раскладка таблицы в PDF может отличаться — при пустом результате вызывающий код должен сообщить пользователю.
 */
export async function parseInventoryBlankPdf(buf: Buffer): Promise<BlankParsedRow[]> {
  const text = await extractInventoryPdfText(buf);
  return parseBlankRowsFromPdfExtractedText(text);
}
