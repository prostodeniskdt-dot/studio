import { prisma } from '@/lib/db';
import { jsonResponse } from '@/lib/http';
import { productFields } from '@/lib/api/product-patch-data';
import { catalogAccess, catalogError, createCard, mapProduct, recipe } from '@/lib/catalog/server';

export async function GET(req: Request) {
  try {
    const {barId, admin} = await catalogAccess(req);
    const products = await prisma.product.findMany({
      where: {OR:[{barId}, {isInLibrary:true, barId:null}]}, orderBy:{updatedAt:'desc'}, include: recipe,
    });
    const allowed = new Set(products.map(p => p.id));
    const visible = products.map(p => {
      const row = mapProduct(p);
      row.premixIngredients = row.premixIngredients.filter(i => allowed.has(i.productId));
      if (!row.barId && !admin) {
        const {createdByUserId, externalCode, defaultSupplierId, reorderPointMl, reorderQuantity, ...publicRow} = row;
        return publicRow;
      }
      return row;
    });
    return jsonResponse({
      personalProducts: visible.filter(p => p.barId === barId),
      libraryProducts: visible.filter(p => p.barId === null),
    });
  } catch (e) { return catalogError(e); }
}

export async function POST(req: Request) {
  try {
    const scope = await catalogAccess(req);
    const body = await req.json();
    const fields = productFields.parse(body.product);
    const product = await prisma.$transaction(tx =>
      createCard(tx, scope, fields, body.product.isInLibrary === true, 'Карточка'));
    return jsonResponse({ok:true, product});
  } catch (e) { return catalogError(e); }
}
