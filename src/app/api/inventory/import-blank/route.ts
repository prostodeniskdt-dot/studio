import { resolveRows } from '@/lib/inventory-import/apply';
import { prisma } from '@/lib/db';
import { BULK_INTERACTIVE_TRANSACTION } from '@/lib/db/transaction-defaults';
import { requireUserId } from '@/lib/auth-server';
import { jsonResponse, statusFromApiError } from '@/lib/http';
import { assertCanWriteBar, resolveWorkingBarContext } from '@/lib/bar-access';
import { listImportFingerprint } from '@/lib/inventory-import/fingerprint';
import { parseInventoryBlankFile, isPremixBlankFilename } from '@/lib/inventory-import/parse-inventory-file';

export const runtime = 'nodejs';

const MAX_BYTES = 22 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const uid = await requireUserId(req);
    const { barId } = await resolveWorkingBarContext(uid, req);
    await assertCanWriteBar(uid, barId);

    const ct = req.headers.get('content-type') ?? '';
    if (!ct.includes('multipart/form-data')) {
      return jsonResponse({ ok: false, error: 'Expected multipart/form-data' }, { status: 400 });
    }

    const form = await req.formData();
    const file = form.get('file');
    const confirmRaw = form.get('confirmDuplicate');
    const confirmDuplicate = confirmRaw === 'true' || confirmRaw === '1';

    if (!(file instanceof Blob)) {
      return jsonResponse({ ok: false, error: 'file обязателен' }, { status: 400 });
    }

    const filename = (file as File).name || 'blank.csv';
    const buf = Buffer.from(await file.arrayBuffer());
    if (buf.length > MAX_BYTES) {
      return jsonResponse({ ok: false, error: 'Файл слишком большой' }, { status: 413 });
    }

    const rows = await parseInventoryBlankFile(buf, filename);
    if (rows.length === 0) {
      return jsonResponse(
        {
          ok: false,
          error: 'NO_ROWS',
          hint:
            'Не удалось извлечь позиции. Для PDF попробуйте CSV или XLSX. Для CSV проверьте кодировку.',
        },
        { status: 400 }
      );
    }

    const importListHash = listImportFingerprint(rows);
    if (!confirmDuplicate) {
      const dup = await prisma.inventorySession.findFirst({
        where: { barId, importListHash },
        select: { id: true },
      });
      if (dup) {
        return jsonResponse({
          ok: false,
          duplicateList: true,
          importListHash,
          rowCount: rows.length,
        } as const);
      }
    }

    const wantPremix = isPremixBlankFilename(filename);

    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.inventorySession.create({
        data: {
          barId,
          name: `Импорт: ${filename.replace(/\.[^.]+$/u, '')} — ${new Date().toLocaleString('ru-RU')}`,
          status: 'in_progress',
          importListHash,
          createdByUserId: uid,
        },
      });

      const { rows: items, createdProducts } = await resolveRows(tx, barId, uid, rows, wantPremix);
      await tx.inventoryLine.createMany({
        data: items.map(line => ({ inventorySessionId: session.id, startStock: 0, purchases: 0, sales: 0, theoreticalEndStock: 0, differenceMoney: 0, differencePercent: 0, differenceVolume: 0, ...line })),
      });
      return { sessionId: session.id, createdProducts, lineCount: rows.length };
    }, BULK_INTERACTIVE_TRANSACTION);

    return jsonResponse({
      ok: true,
      ...result,
      wantPremix,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'UNSUPPORTED_FORMAT') {
      return jsonResponse({ ok: false, error: 'Поддерживаются файлы CSV, XLSX и PDF' }, { status: 400 });
    }
    return jsonResponse({ ok: false, error: msg }, { status: statusFromApiError(msg) });
  }
}
