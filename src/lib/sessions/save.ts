import { workspaceFetch } from '@/lib/workspace-fetch';
import type { InventorySession, InventoryLine } from '@/lib/types';

type Addition = Pick<InventoryLine, 'productId' | 'stockMode' | 'counted'> & { endStock?: number };
type Edit = Addition & Pick<InventoryLine, 'id' | 'revision' | 'startStock' | 'sales' | 'purchases' | 'endStock'>;

export async function saveInventory(id: string, body: {
  inventoryImport?: { rows: import('@/lib/inventory-import/types').BlankParsedRow[]; isPremix: boolean };
  addProductLines?: Addition[];
  upsertLines?: Edit[];
  session?: { status: 'completed' };
  snapshot?: Pick<InventoryLine, 'id' | 'revision'>[];
}): Promise<{session: InventorySession; lines: InventoryLine[]}> {
  const response = await workspaceFetch('/api/sessions/' + id, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.ok || !Array.isArray(result.lines) || !result.session) {
    throw new Error(result.error || 'Сохранение не подтверждено');
  }
  return result;
}
