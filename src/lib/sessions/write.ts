import { resolveRows } from '@/lib/inventory-import/apply';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { BULK_INTERACTIVE_TRANSACTION } from '@/lib/db/transaction-defaults';
import { calculateLineFields } from '@/lib/calculations';

const amount = z.number().finite().nonnegative();
const addition = z.object({
  productId: z.string().min(1),
  stockMode: z.enum(['volume_ml', 'pieces', 'grams', 'kilograms']).optional(),
  counted: z.boolean().optional(),
  endStock: amount.optional(),
});
const change = addition.extend({
  id: z.string().min(1), revision: z.number().int().nonnegative(),
  startStock: amount, purchases: amount, sales: amount, endStock: amount,
});
export const patchSchema = z.object({
  inventoryImport: z.object({
    isPremix: z.boolean(),
    rows: z.array(z.object({
      name: z.string().trim().min(1), unitRaw: z.string(), group: z.string(),
      code: z.string(), barcode: z.string(), quantityFact: amount.nullable(),
      tareG: amount.optional(), bottleMl: amount.optional(), volumeConflict: z.boolean().optional(),
    })).min(1),
  }).optional(),
  session: z.object({ name: z.string().trim().min(1).optional(), status: z.literal('completed').optional() }).optional(),
  addProductLine: addition.optional(),
  addProductLines: addition.array().optional(),
  upsertLines: change.array().optional(),
  // Compare the entire snapshot on close, including lines this client didn't edit.
  snapshot: z.array(change.pick({ id: true, revision: true })).optional(),
}).strict();

export class InventoryConflict extends Error {
  constructor() { super('Данные уже изменились. Обновите страницу и сверьте свои замеры.'); }
}

export function writeInventory(id: string, barId: string, uid: string, body: z.infer<typeof patchSchema>) {
  return prisma.$transaction(async tx => {
    // Writers for one session serialize here, including closing and concurrent additions.
    const lock = await tx.inventorySession.updateMany({
      where: { id, barId, status: { not: 'completed' } },
      data: { updatedAt: new Date(), name: body.session?.name },
    });
    if (!lock.count) throw new InventoryConflict();
    const lines = await tx.inventoryLine.findMany({ where: { inventorySessionId: id } });
    const byId = new Map(lines.map(l => [l.id, l]));
    const productsInSession = new Set(lines.map(l => l.productId));
    const closing = body.session?.status === 'completed';
    if (closing || body.inventoryImport) {
      const expected = new Map(body.snapshot?.map(l => [l.id, l.revision]));
      if (expected.size !== lines.length || lines.some(l => expected.get(l.id) !== l.revision)) {
        throw new InventoryConflict();
      }
    }
    const adds = [...(body.addProductLines ?? []), ...(body.addProductLine ? [body.addProductLine] : [])];
    const edits = body.upsertLines ?? [];
    if (body.inventoryImport) {
      if (adds.length || edits.length || body.session) throw new Error('Импорт выполняется отдельно');
      const imported = await resolveRows(tx, barId, uid, body.inventoryImport.rows, body.inventoryImport.isPremix);
      for (const row of imported.rows) {
        const existing = lines.filter(l => l.productId === row.productId);
        if (!existing.length) adds.push(row);
        else if (row.counted) {
          const prior = existing[0];
          if (existing.length > 1 || row.stockMode !== prior.stockMode) {
            throw new Error('Неоднозначная позиция или разные единицы измерения. Проверьте бланк.');
          }
          if (prior.counted && prior.endStock !== row.endStock) {
            throw new Error('В бланке изменён уже принятый остаток. Сверьте замер вручную.');
          }
          if (!prior.counted) edits.push({ ...prior, ...row });
        }
      }
    }
    const products = await tx.product.findMany({
      where: { id: { in: [...adds, ...edits].map(l => l.productId) }, OR: [{ barId }, { isInLibrary: true, barId: null }] },
      select: { id: true, bottleVolumeMl: true, costPerBottle: true, portionVolumeMl: true },
    });
    const byProduct = new Map(products.map(p => [p.id, p]));
    for (const item of [...adds, ...edits]) {
      const product = byProduct.get(item.productId);
      if (!product) throw new Error('Товар недоступен');
      const edit = 'revision' in item ? change.parse(item) : undefined;
      const previous = edit && byId.get(edit.id);
      if (edit && (!previous || previous.productId !== edit.productId || previous.revision !== edit.revision)) {
        throw new InventoryConflict();
      }
      const values = {
        stockMode: item.stockMode ?? previous?.stockMode ?? 'volume_ml',
        startStock: edit?.startStock ?? 0, sales: edit?.sales ?? 0, purchases: edit?.purchases ?? 0,
        counted: item.counted ?? (item.endStock !== undefined), endStock: item.endStock ?? 0,
      };
      if (!values.counted && values.endStock !== 0) throw new Error('Проверьте значение остатка');
      const data = { ...values, ...calculateLineFields(values, product) };
      if (edit) {
        const updated = await tx.inventoryLine.updateMany({
          where: { id: edit.id, inventorySessionId: id, revision: edit.revision },
          data: { ...data, revision: { increment: 1 } },
        });
        if (!updated.count) throw new InventoryConflict();
      } else {
        if (productsInSession.has(item.productId)) throw new InventoryConflict();
        productsInSession.add(item.productId);
        await tx.inventoryLine.create({ data: { ...data, productId: item.productId, inventorySessionId: id } });
      }
    }
    if (closing) {
      if (!lines.length || await tx.inventoryLine.count({ where: { inventorySessionId: id, counted: false } })) {
        throw new Error('Укажите все остатки. Если товара нет, введите 0.');
      }
      await tx.inventorySession.update({ where: { id }, data: { status: 'completed', closedAt: new Date() } });
    }
    const session = await tx.inventorySession.findUniqueOrThrow({ where: { id } });
    return { session, lines: await tx.inventoryLine.findMany({ where: { inventorySessionId: id }, orderBy: { id: 'asc' } }) };
  }, BULK_INTERACTIVE_TRANSACTION);
}
