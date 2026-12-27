import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ProductCategory } from '@prisma/client';
import { config } from 'dotenv';


config({ path: ['.env.local', '.env'] });

async function main() {
  const candidates = [
    path.join(process.cwd(), 'Таблица.pdf'),
    path.join(process.cwd(), 'table.pdf'),
    path.join(process.cwd(), 'Таблица', 'Таблица.pdf'),
  ];

  let pdfPath: string | null = null;
  for (const p of candidates) {
    try {
      await fs.access(p);
      pdfPath = p;
      break;
    } catch {
      // ignore
    }
  }

  if (!pdfPath) {
    throw new Error(
      `Не найден файл с таблицей. Положите PDF в корень проекта как "Таблица.pdf" (или "table.pdf").`,
    );
  }

  const require = createRequire(import.meta.url);
  const pdfParse = require('pdf-parse') as unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = pdfParse as any;
  const PDFParseCtor = mod?.PDFParse;
  if (typeof PDFParseCtor !== 'function') {
    throw new Error('Не удалось инициализировать pdf-parse (не найден класс PDFParse).');
  }

  const verbosity = mod?.VerbosityLevel?.ERRORS ?? 0;
  const parser = new PDFParseCtor({ verbosity, url: pdfPath });
  await parser.load();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const textResult: any = await parser.getText();
  const text: string =
    typeof textResult === 'string'
      ? textResult
      : typeof textResult?.text === 'string'
        ? textResult.text
        : '';
  await parser.destroy();
  if (!text) throw new Error('PDF прочитан, но текст извлечь не удалось.');

  const lines = text
    .split(/\r?\n/g)
    .map((l) => l.trim())
    .filter(Boolean);

  type Row = {
    name: string;
    category: ProductCategory;
    bottleVolumeMl: number;
    emptyBottleWeightG: number | null;
  };

  const categoryMap: Array<{ ru: string; category: ProductCategory }> = [
    { ru: 'шотландский виски', category: ProductCategory.Whiskey },
    { ru: 'ирландский', category: ProductCategory.Whiskey },
    { ru: 'бурбон', category: ProductCategory.Whiskey },
    { ru: 'виски', category: ProductCategory.Whiskey },
    { ru: 'водка', category: ProductCategory.Vodka },
    { ru: 'ром', category: ProductCategory.Rum },
    { ru: 'джин', category: ProductCategory.Gin },
    { ru: 'текила', category: ProductCategory.Tequila },
    { ru: 'ликёр', category: ProductCategory.Liqueur },
    { ru: 'коньяк', category: ProductCategory.Brandy },
    { ru: 'бренди', category: ProductCategory.Brandy },
    { ru: 'вермут', category: ProductCategory.Vermouth },
    { ru: 'вино', category: ProductCategory.Wine },
    { ru: 'пиво', category: ProductCategory.Beer },
    { ru: 'сироп', category: ProductCategory.Syrup },
    { ru: 'биттер', category: ProductCategory.Bitters },
    { ru: 'абсент', category: ProductCategory.Absinthe },
  ].sort((a, b) => b.ru.length - a.ru.length);

  function parseIntSafe(s: string): number | null {
    const n = Number.parseInt(s.replace(/[^\d-]/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  }

  let skippedCount = 0;

  function parseRow(line: string): Row | null {
    if (
      line === 'Таблица' ||
      line.startsWith('Название напитка') ||
      /^--\s*\d+\s*of\s*\d+\s*--$/i.test(line)
    ) {
      return null;
    }

    // Expect "... <volume> мл <weight> г" (weight may be missing)
    const m = line.match(/^(.*)\s+(\d+)\s*мл(?:\s+(\d+)\s*г)?$/i);
    if (!m) {
      skippedCount++;
      return null;
    }

    const left = m[1].trim();
    const bottleVolumeMl = parseIntSafe(m[2]);
    const emptyBottleWeightG = m[3] ? parseIntSafe(m[3]) : null;
    if (!bottleVolumeMl) return null;

    const lower = left.toLowerCase();
    let chosen: (typeof categoryMap)[number] | null = null;
    for (const c of categoryMap) {
      if (lower.endsWith(c.ru)) {
        chosen = c;
        break;
      }
    }

    if (!chosen) {
      // fallback: last token is category
      const parts = left.split(/\s+/g);
      if (parts.length < 2) return null;
      const fallbackCategory = parts.at(-1)!.toLowerCase();
      const matched = categoryMap.find((c) => c.ru === fallbackCategory);
      chosen = matched ?? { ru: fallbackCategory, category: ProductCategory.Other };
    }

    const name = left.slice(0, left.length - chosen.ru.length).trim();
    if (!name) return null;

    return {
      name,
      category: chosen.category,
      bottleVolumeMl,
      emptyBottleWeightG: emptyBottleWeightG ?? null,
    };
  }

  const rows: Row[] = [];
  for (const line of lines) {
    const r = parseRow(line);
    if (r) rows.push(r);
  }

  const dedup = new Map<string, Row>();
  for (const r of rows) {
    const key = `${r.name}__${r.category}__${r.bottleVolumeMl}`;
    if (!dedup.has(key)) dedup.set(key, r);
  }

  const want = [...dedup.values()];

  console.log('Распознано позиций', want.length, 'Пропущено строк', skippedCount);
  if (!process.argv.includes('--apply') || process.argv.includes('--dry-run')) {
    console.log('Предпросмотр. Для добавления новых карточек библиотеки укажите --apply.');
    return;
  }
  const { prisma } = await import('../src/lib/db');
  try {
    const created = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(26220002)`;
      const existing = await tx.product.findMany({
        where: { isInLibrary: true, barId: null },
        select: { name: true, bottleVolumeMl: true },
      });
      const key = (r: { name: string; bottleVolumeMl: number }) =>
        r.name.toLowerCase().trim() + '|' + r.bottleVolumeMl;
      const seen = new Set(existing.map(key));
      const data = want.filter(row => {
        if (seen.has(key(row))) return false;
        seen.add(key(row));
        return true;
      }).map(row => ({ ...row, fullBottleWeightG: null, isInLibrary: true, usesVolumeCalculator: true }));
      if (!data.length) return 0;
      return (await tx.product.createMany({ data })).count;
    });
    console.log('Добавлено новых карточек', created);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
