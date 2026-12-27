import type { Prisma } from '@prisma/client';
import type { BlankParsedRow } from './types';
import { findBestProductMatch } from './match';
import { resolveImportRowEconomics } from './row-handling';
import { guessCategoryFromText } from './category-guess';

// Both new and open inventories use the same matching policy. An import can
// create a local card, but never changes a card already used by the bar.
export async function resolveRows(tx: Prisma.TransactionClient, barId: string, uid: string,
  rows: BlankParsedRow[], isPremix: boolean) {
  await tx.$queryRaw`SELECT id FROM "Bar" WHERE id = ${barId} FOR UPDATE`;
  const select = { id: true, name: true, barcode: true, externalCode: true, isPremix: true,
    bottleVolumeMl: true, emptyBottleWeightG: true, usesVolumeCalculator: true } as const;
  const pool = await tx.product.findMany({ where: { barId, isPremix, isActive: true }, select });
  const result = [];
  let createdProducts = 0;
  const seen = new Set<string>();
  for (const row of rows) {
    const econ = resolveImportRowEconomics(row);
    const match = findBestProductMatch(row, pool, isPremix, {
      exactOnly: true, usesVolumeCalculator: econ.usesVolumeCalculator,
    });
    let productId = match?.productId;
    if (!productId) {
      const product = await tx.product.create({
        data: {
          barId, createdByUserId: uid, name: row.name.trim(),
          category: isPremix ? 'Premix' : guessCategoryFromText(row.group, row.name),
          isPremix, costCalculationMode: isPremix ? 'manual' : null,
          bottleVolumeMl: econ.defaultBottleMl, emptyBottleWeightG: row.tareG ?? null,
          usesVolumeCalculator: econ.usesVolumeCalculator,
          externalCode: row.code?.trim() || null, barcode: row.barcode?.replace(/\s/g, '') || null,
        }, select,
      });
      pool.push(product);
      productId = product.id;
      createdProducts++;
    }
    if (seen.has(productId)) throw new Error('В бланке повторяется товар «' + row.name + '». Уточните фасовку или артикул.');
    seen.add(productId);
    result.push({ productId, stockMode: econ.stockMode, counted: row.quantityFact != null, endStock: econ.endStock });
  }
  return { rows: result, createdProducts };
}
