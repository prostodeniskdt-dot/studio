import { prisma } from '@/lib/db';
import { InventoryConflict, patchSchema, writeInventory } from '@/lib/sessions/write';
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

    const session = await prisma.inventorySession.findFirst({
      where: { id },
      include: { lines: true },
    });
    if (!session) return jsonResponse({ ok: false, error: 'Not found' }, { status: 404 });
    await assertSelectedBar(uid, session.barId, req);

    return jsonResponse({
      ok: true,
      session: {
        ...session,
        createdAt: toIso(session.createdAt),
        closedAt: toIso(session.closedAt),
        updatedAt: toIso(session.updatedAt),
      },
      lines: session.lines.map((l) => ({
        ...l,
        createdAt: toIso(l.createdAt),
        updatedAt: toIso(l.updatedAt),
      })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const uid = await requireUserId(req);
    const { id } = await ctx.params;
    const session = await prisma.inventorySession.findUnique({ where: { id } });
    if (!session) return jsonResponse({ ok: false, error: 'Не найдено' }, { status: 404 });
    await assertSelectedBar(uid, session.barId, req, true);
    const parsed = patchSchema.safeParse(await readJson(req));
    if (!parsed.success) return jsonResponse({ ok: false, error: 'Проверьте остатки и обновите страницу.' }, { status: 400 });
    const result = await writeInventory(id, session.barId, uid, parsed.data);
    return jsonResponse({ ok: true, ...result });
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Ошибка записи';
    return jsonResponse({ ok: false, error }, { status: e instanceof InventoryConflict ? 409 : statusFromApiError(error) });
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const uid = await requireUserId(req);
    const { id } = await ctx.params;

    const session = await prisma.inventorySession.findFirst({ where: { id } });
    if (!session) return jsonResponse({ ok: false, error: 'Not found' }, { status: 404 });
    await assertSelectedBar(uid, session.barId, req, true);

    await prisma.inventorySession.delete({ where: { id } });
    return jsonResponse({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}

