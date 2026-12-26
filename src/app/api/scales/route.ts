import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { requireSession } from '@/lib/auth-server';
import { resolveWorkingBarContext } from '@/lib/bar-access';
import { prisma } from '@/lib/db';
import { jsonResponse, statusFromApiError } from '@/lib/http';
import { FRESH_MS, MAX_GRAMS } from '@/lib/scales/renpho';

const id = z.string().uuid();
const counter = z.number().int().min(0).max(2147483647);
const grams = z.number().int().min(1).max(MAX_GRAMS);
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('share') }),
  z.object({ action: z.literal('stop'), id }),
  z.object({ action: z.literal('publish'), id, sequence: counter, cycle: counter,
    grams: grams.nullable(), remaining: z.number().int().min(0).max(FRESH_MS) }),
  z.object({ action: z.literal('join'), code: z.string().regex(/^\d{6}$/) }),
  z.object({ action: z.literal('read'), id }),
  z.object({ action: z.literal('take'), id, cycle: counter, grams }),
]);
const lease = 12_000;
const reply = (data: object, status = 200) =>
  jsonResponse(data, { status, headers: { 'cache-control': 'no-store' } });
const missing = () => reply({ error: 'Передача не найдена. Проверьте код и подключение весов.' }, 404);

export async function POST(req: Request) {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
      req.headers.get('sec-fetch-site') === 'cross-site') return reply({}, 403);
  try {
    const { userId, sessionId } = await requireSession(req);
    const { barId, access } = await resolveWorkingBarContext(userId);
    if (access === 'viewer') return reply({ error: 'Требуются права сотрудника бара.' }, 403);
    const parsed = command.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'Проверьте параметры весов.' }, 400);
    const cmd = parsed.data;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + lease);
    const stations = prisma.scaleStation;
    if (cmd.action === 'share') {
      await stations.deleteMany({ where: { expiresAt: { lte: now } } });
      const station = await prisma.$transaction(async tx => {
        await tx.scaleStation.deleteMany({ where: { sessionId } });
        return tx.scaleStation.create({
          data: { sessionId, barId, code: String(randomInt(100000, 1000000)), expiresAt, validUntil: now },
          select: { id: true, code: true },
        });
      });
      return reply(station);
    }
    if (cmd.action === 'stop') {
      await stations.deleteMany({ where: { id: cmd.id, sessionId, barId } });
      return reply({ ok: true });
    }
    const active = { barId, expiresAt: { gt: now } };
    if (cmd.action === 'publish') {
      const updated = await stations.updateMany({
        where: { ...active, id: cmd.id, sessionId, sequence: { lt: cmd.sequence }, cycle: { lte: cmd.cycle } },
        data: { cycle: cmd.cycle, sequence: cmd.sequence, grams: cmd.grams,
          validUntil: new Date(now.getTime() + cmd.remaining), expiresAt },
      });
      return updated.count ? reply({ ok: true }) : missing();
    }
    // Only one receiver may consume the displayed measurement, even across instances.
    if (cmd.action === 'take') {
      const updated = await stations.updateMany({
        where: { ...active, id: cmd.id, cycle: cmd.cycle, grams: cmd.grams,
          validUntil: { gt: now }, claimed: { lt: cmd.cycle } },
        data: { claimed: cmd.cycle },
      });
      return updated.count ? reply({ ok: true }) : reply({ error: 'Замер изменился или уже принят.' }, 409);
    }
    const row = await stations.findFirst({
      where: { ...active, ...(cmd.action === 'join' ? { code: cmd.code } : { id: cmd.id }) },
      select: { id: true, cycle: true, claimed: true, grams: true, validUntil: true, expiresAt: true },
    });
    if (!row) return missing();
    const remaining = Math.min(row.validUntil.getTime(), row.expiresAt.getTime()) - Date.now();
    return reply({ id: row.id, cycle: row.cycle, claimed: row.claimed,
      grams: remaining > 0 ? row.grams : null, remaining: Math.max(0, remaining) });
  } catch (e) {
    const status = statusFromApiError(e instanceof Error ? e.message : '');
    if (status === 401 || status === 403) return reply({ error: 'Проверьте авторизацию.' }, status);
    return reply({ error: 'Передача временно недоступна. Повторите подключение.' }, 503);
  }
}
