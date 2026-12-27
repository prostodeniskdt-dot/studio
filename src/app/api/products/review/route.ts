import { prisma } from '@/lib/db';
import { jsonResponse } from '@/lib/http';
import { productFields } from '@/lib/api/product-patch-data';
import { catalogAccess, catalogError, CatalogConflict, createCard } from '@/lib/catalog/server';
import { z } from 'zod';

export async function GET(req: Request) {
  try {
    const scope = await catalogAccess(req);
    if (!scope.admin) throw new Error('Forbidden');
    const pending = await prisma.catalogEvent.findMany({where:{kind:'pending'},
      select:{id:true,payload:true,createdAt:true},orderBy:{createdAt:'asc'},take:100});
    return jsonResponse({pending});
  } catch (e) { return catalogError(e); }
}

export async function POST(req: Request) {
  try {
    const scope = await catalogAccess(req);
    if (!scope.admin || scope.access === 'viewer') throw new Error('Forbidden');
    const {id,approve} = z.object({id:z.string(),approve:z.boolean()}).parse(await req.json());
    const product = await prisma.$transaction(async tx => {
      const decision = approve ? 'approved' : 'rejected';
      const [entry] = await tx.catalogEvent.updateManyAndReturn({where:{id,kind:'pending'},data:{kind:decision}});
      if (!entry) throw new CatalogConflict('Предложение уже рассмотрено.');
      const copy = approve ? await createCard(tx, scope, productFields.parse(entry.payload),true,'Модерация') : null;
      await tx.catalogEvent.create({data:{actorId:scope.uid,barId:entry.barId,productId:entry.productId,
        kind:'decision',payload:{decision,entry:id,copy:copy?.id ?? null}}});
      return copy;
    });
    return jsonResponse({ok:true,product});
  } catch (e) { return catalogError(e); }
}
