import { prisma } from '@/lib/db';
import { requireUserId } from '@/lib/auth-server';
import { jsonResponse, readJson, statusFromApiError } from '@/lib/http';
import { assertCanWriteBar, resolveWorkingBarContext } from '@/lib/bar-access';

function toIso(d: Date | null | undefined) {
  return d ? d.toISOString() : null;
}

export async function GET(req: Request) {
  try {
    const uid = await requireUserId(req);
    const { barId } = await resolveWorkingBarContext(uid, req);
    const orders = await prisma.purchaseOrder.findMany({
      where: { barId },
      include: { lines: true, supplier: true },
      orderBy: { orderDate: 'desc' },
    });

    return jsonResponse({
      ok: true,
      orders: orders.map((o) => ({
        ...o,
        orderDate: toIso(o.orderDate),
        expectedDeliveryDate: toIso(o.expectedDeliveryDate),
        createdAt: toIso(o.createdAt),
        updatedAt: toIso(o.updatedAt),
      })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}

type UpsertBody = {
  order: {
    id?: string;
    supplierId: string;
    status: string;
    orderDate: string; // ISO
  };
};

export async function POST(req: Request) {
  try {
    const uid = await requireUserId(req);
    const { barId } = await resolveWorkingBarContext(uid, req);
    await assertCanWriteBar(uid, barId);
    const body = await readJson<UpsertBody>(req);

    if (!body.order.supplierId || !await prisma.supplier.count({ where: { id: body.order.supplierId, barId } })) throw new Error('Поставщик недоступен');
    const created = await prisma.purchaseOrder.create({
      data: {
        id: body.order.id ?? undefined,
        barId,
        supplierId: body.order.supplierId,
        status: body.order.status as any,
        orderDate: new Date(body.order.orderDate),
        createdByUserId: uid,
      },
    });

    return jsonResponse({ ok: true, order: created });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}

// Add the recommended quantity once, even when two employees tap the same item.
export async function PATCH(req: Request) {
  try {
    const uid = await requireUserId(req);
    const { barId } = await resolveWorkingBarContext(uid, req);
    await assertCanWriteBar(uid, barId);
    const { productId } = await readJson<{ productId: string }>(req);
    if (!productId) throw new Error('Выберите товар');
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Bar" WHERE id = ${barId} FOR UPDATE`;
      const product = await tx.product.findFirst({
        where: { id: productId, barId }, include: { defaultSupplier: true },
      });
      if (!product?.defaultSupplier || product.defaultSupplier.barId !== barId) {
        throw new Error('Укажите поставщика в карточке товара.');
      }
      const quantity = product.reorderQuantity;
      if (!quantity || quantity <= 0 || !Number.isInteger(quantity)) {
        throw new Error('Укажите целое количество для заказа в карточке товара.');
      }
      const supplierId = product.defaultSupplier.id;
      const draft = await tx.purchaseOrder.findFirst({
        where: { barId, supplierId, status: 'draft' }, orderBy: { createdAt: 'desc' },
      });
      const order = draft ?? await tx.purchaseOrder.create({
        data: { barId, supplierId, createdByUserId: uid },
      });
      const key = { purchaseOrderId: order.id, productId };
      const existing = await tx.purchaseOrderLine.findFirst({ where: key });
      if (!existing) await tx.purchaseOrderLine.create({
        data: { ...key, quantity, costPerItem: product.costPerBottle ?? 0 },
      });
      return { alreadyAdded: !!existing, orderId: order.id };
    });
    return jsonResponse({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Ошибка заказа';
    return jsonResponse({ ok: false, error }, { status: statusFromApiError(error) });
  }
}
