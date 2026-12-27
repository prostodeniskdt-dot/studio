import { prisma } from '@/lib/db';
import { BULK_INTERACTIVE_TRANSACTION } from '@/lib/db/transaction-defaults';
import { requireUserId } from '@/lib/auth-server';
import { jsonResponse, readJson, statusFromApiError } from '@/lib/http';
import { assertSelectedBar } from '@/lib/bar-access';

function toIso(d: Date | null | undefined) {
  return d ? d.toISOString() : null;
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const uid = await requireUserId(req);
    const { id } = await ctx.params;

    const order = await prisma.purchaseOrder.findFirst({
      where: { id },
      include: { lines: true, supplier: true },
    });
    if (!order) return jsonResponse({ ok: false, error: 'Not found' }, { status: 404 });
    await assertSelectedBar(uid, order.barId, req);

    return jsonResponse({
      ok: true,
      order: {
        ...order,
        orderDate: toIso(order.orderDate),
        expectedDeliveryDate: toIso(order.expectedDeliveryDate),
        createdAt: toIso(order.createdAt),
        updatedAt: toIso(order.updatedAt),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}

type PatchBody = {
  order?: Partial<{
    supplierId: string;
    status: string;
    orderDate: string; // ISO
  }>;
  // line operations
  addLine?: { productId: string };
  deleteLineId?: string;
  updateLines?: Array<{ id: string; quantity: number; costPerItem: number; receivedQuantity: number }>;
};

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const uid = await requireUserId(req);
    const { id } = await ctx.params;
    const body = await readJson<PatchBody>(req);

    const order = await prisma.purchaseOrder.findFirst({ where: { id } });
    if (!order) return jsonResponse({ ok: false, error: 'Not found' }, { status: 404 });
    await assertSelectedBar(uid, order.barId, req, true);

    const updated = await prisma.$transaction(async tx => {
      if (body.order) {
        const { supplierId, status, orderDate } = body.order;
        if (supplierId && !await tx.supplier.count({ where: { id: supplierId, barId: order.barId } })) {
          throw new Error('Поставщик недоступен');
        }
        await tx.purchaseOrder.update({ where: { id, barId: order.barId }, data: {
          supplierId, status: status as typeof order.status, orderDate: orderDate ? new Date(orderDate) : undefined,
        } });
      }
      if (body.addLine) {
        const product = await tx.product.findFirst({ where: { id: body.addLine.productId,
          OR: [{barId: order.barId}, {isInLibrary: true, barId: null}] } });
        if (!body.addLine.productId || !product) throw new Error('Товар недоступен');
        await tx.purchaseOrderLine.create({ data: {
          purchaseOrderId: id, productId: product.id, quantity: 1, costPerItem: product.costPerBottle ?? 0,
        } });
      }
      if (body.deleteLineId) {
        await tx.purchaseOrderLine.delete({ where: { id: body.deleteLineId, purchaseOrderId: id } });
      }
      for (const line of body.updateLines ?? []) {
        const { quantity, costPerItem, receivedQuantity } = line;
        if (!Number.isInteger(quantity) || quantity <= 0 || !Number.isInteger(receivedQuantity) ||
            receivedQuantity < 0 || !Number.isFinite(costPerItem) || costPerItem < 0) throw new Error('Проверьте количество и цену');
        await tx.purchaseOrderLine.update({ where: { id: line.id, purchaseOrderId: id },
          data: { quantity, costPerItem, receivedQuantity } });
      }
      return tx.purchaseOrder.findFirst({ where: { id, barId: order.barId }, include: { lines: true, supplier: true } });
    }, BULK_INTERACTIVE_TRANSACTION);

    return jsonResponse({
      ok: true,
      order: updated
        ? {
            ...updated,
            orderDate: toIso(updated.orderDate),
            expectedDeliveryDate: toIso(updated.expectedDeliveryDate),
            createdAt: toIso(updated.createdAt),
            updatedAt: toIso(updated.updatedAt),
          }
        : null,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const uid = await requireUserId(req);
    const { id } = await ctx.params;

    const order = await prisma.purchaseOrder.findFirst({ where: { id } });
    if (!order) return jsonResponse({ ok: false, error: 'Not found' }, { status: 404 });
    await assertSelectedBar(uid, order.barId, req, true);

    await prisma.purchaseOrder.delete({ where: { id } });
    return jsonResponse({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}
