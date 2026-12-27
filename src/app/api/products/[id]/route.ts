import { prisma } from '@/lib/db';
import { jsonResponse } from '@/lib/http';
import { patchFields, productFields } from '@/lib/api/product-patch-data';
import { catalogAccess, catalogError, CatalogConflict, changeCard, lockCard, publication, record, validateCard } from '@/lib/catalog/server';

type Context = { params: Promise<{id:string}> };

export async function PATCH(req: Request, ctx: Context) {
  try {
    const scope = await catalogAccess(req);
    const {id} = await ctx.params;
    const body = await req.json();
    const result = await prisma.$transaction(async tx => {
      const p = await lockCard(tx,id,scope, body.expectedUpdatedAt);
      if (body.sendToLibrary === true) {
        if (!p.barId) throw new Error('Forbidden');
        const proposal = productFields.parse(publication(p));
        await validateCard(tx,proposal,null);
        await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`;
        const last = await tx.catalogEvent.findFirst({where:{productId:id,kind:'pending'}});
        if (last) throw new CatalogConflict('Предложение уже ожидает проверки.');
        await record(tx,p,scope.uid,'pending',proposal);
        return {pending:true};
      }
      const fields = patchFields.parse(body.product);
      if (!Object.keys(fields).length) throw new Error('Forbidden');
      if (scope.access === 'staff' && p.barId) throw new Error('Forbidden');
      return {product: await changeCard(tx,scope,p,fields,'Редактирование')};
    });
    return jsonResponse({ok:true, ...result});
  } catch (e) { return catalogError(e); }
}

// Preserve references in finished inventories, orders and recipes.
export async function DELETE(req: Request, ctx: Context) {
  try {
    const {id} = await ctx.params;
    const scope = await catalogAccess(req);
    const product = await prisma.$transaction(async tx => {
      const p = await lockCard(tx,id,scope);
      if (p.barId && scope.access !== 'owner') throw new Error('Forbidden');
      return changeCard(tx,scope,p,{isActive:false},'Архив');
    });
    return jsonResponse({ok:true, product});
  } catch (e) { return catalogError(e); }
}

export async function GET(req: Request, ctx: Context) {
  try {
    const {id} = await ctx.params;
    const scope = await catalogAccess(req);
    const card = await prisma.product.findFirst({where:{id, OR:[{barId:scope.barId},{barId:null,isInLibrary:true}]}});
    if (!card || (!card.barId && !scope.admin)) throw new Error('Forbidden');
    const events = await prisma.catalogEvent.findMany({
      where:{productId:id,barId:card.barId,kind:{in:['updated','created']}},
      select:{createdAt:true,payload:true},orderBy:{createdAt:'desc'},take:30,
    });
    return jsonResponse({events});
  } catch (e) { return catalogError(e); }
}
