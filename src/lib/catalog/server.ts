import { Prisma, type Product } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/auth-server';
import { resolveWorkingBarContext } from '@/lib/bar-access';
import { jsonResponse, statusFromApiError } from '@/lib/http';
import type { CatalogFields } from '@/lib/api/product-patch-data';
import { ZodError } from 'zod';

export class CatalogConflict extends Error {}
export class InvalidCard extends Error {}
export function catalogError(e: unknown) {
  const message = e instanceof Error ? e.message : '';
  const status = e instanceof CatalogConflict ? 409 : statusFromApiError(message);
  const error = status === 401 || status === 403 ? 'Недостаточно прав' :
    e instanceof CatalogConflict || e instanceof InvalidCard ? message :
    e instanceof ZodError ? 'Проверьте название, объём, веса и состав.' :
    'Не удалось сохранить данные. Обновите страницу и повторите попытку.';
  return jsonResponse({ok: false, error}, {status});
}

export async function catalogAccess(req: Request) {
  const uid = await requireUserId(req);
  const ctx = await resolveWorkingBarContext(uid, req);
  const user = await prisma.userProfile.findUniqueOrThrow({where:{id: uid},select:{role:true}});
  return { ...ctx, uid, admin: user.role === 'admin' };
}
export type Scope = Awaited<ReturnType<typeof catalogAccess>>;
export function requireEditor(scope: Scope, library: boolean) {
  if (scope.access === 'viewer' || (library && !scope.admin)) throw new Error('Forbidden');
}

export const recipe = { premixIngredients: {
  select: { ingredientProductId: true, volumeMl: true, ratio: true },
} } as const;

export type WithRecipe = Prisma.ProductGetPayload<{include: typeof recipe}>;
export function mapProduct(p: WithRecipe) {
  const {premixIngredients, ...fields} = p;
  return { ...fields, premixIngredients: premixIngredients.map(({ingredientProductId, ...i}) =>
    ({ ...i, productId: ingredientProductId })) };
}

export async function lockCard(tx: Prisma.TransactionClient, id: string, scope: Scope, version?: string) {
  const card = await tx.product.findFirst({
    where: {id, OR: [{barId: scope.barId}, {isInLibrary: true, barId: null}]}, include: recipe,
  });
  if (!card) throw new Error('Forbidden');
  requireEditor(scope, card.barId === null);
  if (version && card.updatedAt.toISOString() !== version) throw new CatalogConflict('Карточка изменилась. Откройте её заново.');
  return card;
}

export async function validateCard(tx: Prisma.TransactionClient, fields: Partial<CatalogFields>,
  barId: string | null, current?: Product) {
  const next = {...current, ...fields};
  if (fields.fullBottleWeightG !== undefined || fields.emptyBottleWeightG !== undefined) {
    if (next.fullBottleWeightG != null && next.fullBottleWeightG <= (next.emptyBottleWeightG ?? 0)) {
      throw new InvalidCard('Полная бутылка должна быть тяжелее пустой.');
    }
  }
  if (current && fields.category && current.isPremix !== (fields.category === 'Premix')) {
    throw new InvalidCard('Для смены типа создайте новую карточку.');
  }
  if (fields.defaultSupplierId && (!barId || !await tx.supplier.count({where: {id: fields.defaultSupplierId, barId}}))) {
    throw new InvalidCard('Поставщик недоступен');
  }
  const { premixIngredients: items, ...data } = fields;
  if (items?.length) {
    const ids = items.map(i => i.productId);
    if (next.category !== 'Premix' || ids.includes(current?.id ?? '') ||
        await tx.product.count({where: {id: {in: ids}, OR: [
          ...(barId ? [{barId}] : []), {isInLibrary: true, barId: null},
        ]}}) !== ids.length) {
      throw new InvalidCard('Проверьте ингредиенты. Для общей рецептуры нужны уникальные товары из общей библиотеки.');
    }
  }
  if (data.barcode !== undefined) data.barcode = data.barcode?.replace(/\s/g,'') || null;
  if (data.defaultSupplierId === '') data.defaultSupplierId = null;
  return data;
}

export function record(tx: Prisma.TransactionClient, p: Product, actorId: string, kind: string, payload: object) {
  return tx.catalogEvent.create({data: {productId: p.id, barId:p.barId, actorId, kind,
    payload: JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonValue }});
}

export async function createCard(tx: Prisma.TransactionClient, scope: Scope, fields: CatalogFields,
  library: boolean, source: string) {
  requireEditor(scope, library);
  const barId = library ? null : scope.barId;
  const data = await validateCard(tx, fields, barId);
  const p = await tx.product.create({
    data: { ...data, barId, isInLibrary: library, createdByUserId: scope.uid,
      name: fields.name, category: fields.category, bottleVolumeMl: fields.bottleVolumeMl,
      isPremix: fields.category === 'Premix',
      premixIngredients: {create: fields.premixIngredients?.map(i => ({
        ingredientProductId: i.productId, volumeMl: i.volumeMl, ratio:i.ratio,
      }))},
    }, include: recipe,
  });
  await record(tx, p, scope.uid, 'created', {after: mapProduct(p), source});
  return mapProduct(p);
}

export async function changeCard(tx: Prisma.TransactionClient, scope: Scope, p: WithRecipe,
  fields: Partial<CatalogFields>, source: string) {
  if (fields.premixIngredients && p.premixIngredients.length) {
    // Older shared recipes could refer to a private item hidden in the editor.
    // Replacing a filtered ingredient list would silently drop those items.
    const ids = [...new Set(p.premixIngredients.map(i => i.ingredientProductId))];
    const visible = await tx.product.count({where: {id: {in: ids}, OR: [
      ...(p.barId ? [{barId:p.barId}] : []), {isInLibrary:true, barId:null},
    ]}});
    if (visible !== ids.length) throw new CatalogConflict('В рецепте есть недоступные ингредиенты. Состав сохранён без изменений.');
  }
  const data = await validateCard(tx, fields, p.barId, p);
  const applied = await tx.product.updateMany({ where: {id:p.id, updatedAt:p.updatedAt, barId:p.barId},
    data: { ...data, updatedAt: new Date(Math.max(Date.now(), p.updatedAt.getTime()+1)) } });
  if (!applied.count) throw new CatalogConflict('Карточка изменилась. Обновите страницу.');
  if (fields.premixIngredients) {
    await tx.premixIngredient.deleteMany({where:{premixId:p.id}});
    await tx.premixIngredient.createMany({data: fields.premixIngredients.map(i => ({
      premixId:p.id, ingredientProductId:i.productId, volumeMl:i.volumeMl, ratio:i.ratio,
    }))});
  }
  const updated = mapProduct(await tx.product.findUniqueOrThrow({where:{id:p.id}, include:recipe}));
  await record(tx, p, scope.uid, 'updated', {before:mapProduct(p), after:updated, source});
  return updated;
}

// Publication copies only the public profile. No local prices, suppliers or stock codes.
export function publication(p: WithRecipe): CatalogFields {
  const {name,category,subCategory,barcode,bottleVolumeMl,emptyBottleWeightG,fullBottleWeightG,
    usesVolumeCalculator,premixIngredients} = mapProduct(p);
  return {name,category,subCategory,barcode,bottleVolumeMl,emptyBottleWeightG,fullBottleWeightG,
    usesVolumeCalculator,premixIngredients};
}
