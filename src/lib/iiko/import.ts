import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { duplicates, type Item } from './catalog';
import { prisma } from '@/lib/db';
import { BULK_INTERACTIVE_TRANSACTION } from '@/lib/db/transaction-defaults';

function asCard(barId: string, host: string, item: Item) {
  // Stable per source and workspace, including when a supplier renames a SKU.
  const hash = createHash('sha256').update(JSON.stringify([barId, host, item.id])).digest('hex');
  return {
    id: 'c' + hash.slice(0, 24), barId, name: item.name, category: item.category,
    bottleVolumeMl: item.ml, externalCode: item.num || null,
  };
}

async function index(db: Prisma.TransactionClient, barId: string) {
  return duplicates(await db.product.findMany({
    where: {barId}, select:{id:true, name:true, externalCode:true, bottleVolumeMl:true},
  }));
}

export async function markExisting(barId: string, host: string, items: Item[]) {
  const local = await index(prisma, barId);
  return items.map(item => ({...item, existing: local.has(asCard(barId, host, item))}));
}

export function importItems(barId: string, userId: string, host: string, items: Item[]) {
  return prisma.$transaction(async tx => {
    const locked = await tx.$queryRaw<{id:string}[]>`
      SELECT id FROM "Bar" WHERE id = ${barId} AND "ownerUserId" = ${userId} FOR UPDATE`;
    if (!locked.length) throw new Error('Forbidden');
    const local = await index(tx, barId);
    const data = [];
    for (const item of items) {
      const row = asCard(barId, host, item);
      if (local.has(row)) continue;
      local.add(row);
      data.push({...row, createdByUserId:userId, isInLibrary:false});
    }
    if (data.length) {
      const cards = await tx.product.createManyAndReturn({data});
      await tx.catalogEvent.createMany({data:cards.map(card => ({
        productId:card.id, barId, actorId:userId, kind:'created',
        payload:JSON.parse(JSON.stringify({after:card, source:'Импорт из iikoOffice'})),
      }))});
    }
    return {added:data.length, skipped:items.length - data.length};
  }, BULK_INTERACTIVE_TRANSACTION);
}
