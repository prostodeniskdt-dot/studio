import { z } from 'zod';
import { prisma } from '@/lib/db';
import { jsonResponse } from '@/lib/http';
import { productFields } from '@/lib/api/product-patch-data';
import { archive } from '@/lib/catalog/archive';
import { archiveFields, matchesBottle, suggest } from '@/lib/catalog/suggestions';
import { catalogAccess, catalogError, CatalogConflict, changeCard, createCard, lockCard, requireEditor } from '@/lib/catalog/server';

export async function POST(req: Request) {
  try {
    const scope = await catalogAccess(req);
    const input = z.object({row:z.number().int(),library:z.boolean(),
      target:z.object({id:z.string(), updatedAt:z.string().datetime()}).optional()}).parse(await req.json());
    requireEditor(scope, input.library);
    if (!input.library && scope.access !== 'owner') throw new Error('Forbidden');
    const card = archive.find(r => r.row === input.row);
    if (!card || !suggest(card)) throw new CatalogConflict('Уточните фасовку и версию бутылки.');
    const barId = input.library ? null : scope.barId;
    const source = 'Архив Excel · строка ' + card.row + (card.density ? ' · полная масса расчётная при заполнении из архива' : '');
    const product = await prisma.$transaction(async tx => {
      // Serialize two clicks from different tabs or devices.
      await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(26220001, ${input.row}::integer)`;
      if (input.target) {
        const p = await lockCard(tx,input.target.id,scope,input.target.updatedAt);
        const fields = suggest(card,p);
        if (!fields || p.barId !== barId) throw new CatalogConflict('Проверьте версию. Изменения не внесены.');
        return changeCard(tx,scope,p,fields,source);
      }
      const existing = await tx.product.findMany({where:{barId,isPremix:false,isInLibrary:input.library},
        select:{name:true,bottleVolumeMl:true,usesVolumeCalculator:true}});
      if (existing.some(p => matchesBottle(p,card) && (!p.bottleVolumeMl || p.bottleVolumeMl === card.ml))) {
        throw new CatalogConflict('Такая карточка уже есть. Сверьте её с архивом.');
      }
      return createCard(tx,scope,productFields.parse(archiveFields(card)),input.library,source);
    });
    return jsonResponse({ok:true,product});
  } catch (e) { return catalogError(e); }
}
