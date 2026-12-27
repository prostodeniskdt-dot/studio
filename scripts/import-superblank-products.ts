import { config } from 'dotenv';
import { readFileSync } from 'node:fs';
import { parseInventoryBlankXlsx } from '../src/lib/inventory-import/parse-xlsx';
import { resolveRows } from '../src/lib/inventory-import/apply';

async function main() {
  const args = process.argv.slice(2);
  const rows = parseInventoryBlankXlsx(readFileSync('INNVENTsuperblanc894S v.4.2.xlsx'));
  console.log('Распознано позиций', rows.length);
  if (!args.includes('--apply') || args.includes('--dry-run')) {
    console.log('Предпросмотр. Для добавления новых позиций укажите --bar-id=<id> и --apply.');
    return;
  }
  const ids = args.filter(a => a.startsWith('--bar-id='));
  const barId = ids[0]?.slice('--bar-id='.length).trim();
  if (ids.length !== 1 || !barId) throw new Error('Укажите ровно один --bar-id=<id>.');
  config({ path: ['.env.local', '.env'] });
  const { prisma } = await import('../src/lib/db');
  try {
    const result = await prisma.$transaction(async tx => {
      const bar = await tx.bar.findUniqueOrThrow({ where: { id: barId }, select: { ownerUserId: true } });
      return resolveRows(tx, barId, bar.ownerUserId, rows, false);
    }, { timeout: 60000 });
    console.log('Добавлено новых карточек', result.createdProducts);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
