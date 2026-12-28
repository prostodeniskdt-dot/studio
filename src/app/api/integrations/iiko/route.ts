import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireSession } from '@/lib/auth-server';
import { getOwnedBarIdOrThrow } from '@/lib/bar-access';
import { jsonResponse, statusFromApiError } from '@/lib/http';
import { IikoError, previewCatalog } from '@/lib/iiko/client';
import { markExisting, importItems } from '@/lib/iiko/import';

export const runtime = 'nodejs';
const schema = z.discriminatedUnion('action', [
  z.object({
    action:z.literal('preview'), server:z.string().trim().min(1).max(120),
    login:z.string().trim().min(1).max(128), pass:z.string().regex(/^[a-f0-9]{40}$/),
  }).strict(),
  z.object({
    action:z.literal('import'), preview:z.string().uuid(),
    ids:z.array(z.string().min(1).max(100)).min(1).max(3000),
  }).strict(),
]);

// Keep only the sanitized rows, never credentials. An expired or lost
// preview must fail closed, including on a different application instance.
type Preview = {
  sessionId: string; barId: string; host: string; until: number;
  rows: Awaited<ReturnType<typeof markExisting>>;
};
const previews = new Map<string, Preview>();
const attempts = new Map<string, number>();
function reply(data: object, status = 200) {
  return jsonResponse(data, {status, headers:{'Cache-Control':'private, no-store'}});
}

export async function POST(req: Request) {
  let importing = false;
  try {
    const {userId, sessionId} = await requireSession(req);
    const barId = await getOwnedBarIdOrThrow(userId, req);
    if (barId !== req.headers.get('x-bar-id') || req.headers.get('sec-fetch-site') === 'cross-site') {
      throw new Error('Forbidden');
    }
    if (req.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
        Number(req.headers.get('content-length')) > 400000) return reply({error:'Проверьте запрос.'},400);
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({error:'Проверьте адрес, логин и выбранные товары.'},400);

    const now = Date.now();
    for (const [id, preview] of previews) if (preview.until <= now) previews.delete(id);
    for (const [user, until] of attempts) if (until <= now) attempts.delete(user);
    const data = parsed.data;
    if (data.action === 'import') {
      importing = true;
      const snapshot = previews.get(data.preview);
      if (!snapshot || snapshot.sessionId !== sessionId || snapshot.barId !== barId) {
        return reply({error:'Срок просмотра истёк или изменился бар. Проверьте подключение заново.'},409);
      }
      const ids = new Set(data.ids);
      const items = snapshot.rows.filter(row => !row.existing && ids.has(row.id));
      if (items.length !== ids.size) return reply({error:'Обновите список товаров.'},409);
      const result = await importItems(barId, userId, snapshot.host, items);
      return reply(result);
    }

    if (attempts.has(userId)) return reply({error:'Подождите 10 секунд перед повторной проверкой.'},429);
    attempts.set(userId, now + 10000);
    const {host, items, groupsAvailable, closed} = await previewCatalog(data.server, data.login, data.pass);
    if (items.length > 20000) throw new IikoError('Слишком много товаров для предпросмотра. Используйте Excel.');
    const rows = await markExisting(barId,host,items);
    const preview = randomUUID();
    for (const [id, entry] of previews) if (entry.sessionId === sessionId) previews.delete(id);
    let count = rows.length;
    for (const entry of previews.values()) count += entry.rows.length;
    for (const [id, entry] of previews) {
      if (previews.size < 64 && count <= 50000) break;
      count -= entry.rows.length;
      previews.delete(id);
    }
    previews.set(preview,{sessionId,barId,host,rows,until:Date.now()+600000});
    setTimeout(() => previews.delete(preview),600000).unref();
    return reply({preview,rows,groupsAvailable,closed});
  } catch (e) {
    if (e instanceof IikoError) return reply({error:e.message},502);
    const status = statusFromApiError(e instanceof Error ? e.message : '');
    if (status === 401 || status === 403) return reply({error:'Войдите как владелец выбранного бара.'},status);
    return reply({error:importing ? 'Не удалось сохранить товары. Обновите список и попробуйте снова.' :
      'Не удалось загрузить список. Проверьте подключение iikoOffice.'},500);
  }
}
